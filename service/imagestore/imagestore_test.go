package imagestore

import (
	"bytes"
	"context"
	"encoding/base64"
	"errors"
	"hash/crc32"
	"image"
	"image/color"
	"image/gif"
	"image/jpeg"
	"image/png"
	"io"
	"net/http"
	"net/http/httptest"
	"os"
	"path/filepath"
	"runtime"
	"strconv"
	"strings"
	"sync"
	"testing"
	"time"

	"github.com/stretchr/testify/assert"
	"github.com/stretchr/testify/require"
)

// 1x1 lossy WebP.
const tinyWebPBase64 = "UklGRiIAAABXRUJQVlA4IBYAAAAwAQCdASoBAAEADsD+JaQAA3AAAAAA"

func makePNG(t *testing.T, width, height int, alpha uint8) []byte {
	t.Helper()
	img := image.NewNRGBA(image.Rect(0, 0, width, height))
	for y := range height {
		for x := range width {
			img.SetNRGBA(x, y, color.NRGBA{R: uint8(x), G: uint8(y), B: 90, A: alpha})
		}
	}
	var buf bytes.Buffer
	require.NoError(t, png.Encode(&buf, img))
	return buf.Bytes()
}

func makeJPEG(t *testing.T, width, height int) []byte {
	t.Helper()
	img := image.NewRGBA(image.Rect(0, 0, width, height))
	var buf bytes.Buffer
	require.NoError(t, jpeg.Encode(&buf, img, nil))
	return buf.Bytes()
}

func TestValidateKey(t *testing.T) {
	good := []string{"7/2026/12/img_abcdefghij0123456789.png", "1/2026/12/a-b_c.webp", "storage-test/2026/12/ab12.bin"}
	for _, key := range good {
		assert.NoError(t, ValidateKey(key), key)
	}
	bad := []string{
		"", "../etc/passwd", "/abs/path.png", "1/../2/a.png", "1/./a.png", "1//a.png", "a.png",
		"1/2026/12/a.png/", "1/2026/12/a b.png", "1\\2\\a.png", "1/2026/12/a.png%2e", "1/2026/12/.png",
		"1/2026/12/a.PNG", "1/2026/12/a", "C:/x/a.png", strings.Repeat("a/", 300) + "a.png",
	}
	for _, key := range bad {
		assert.ErrorIs(t, ValidateKey(key), ErrInvalidKey, key)
	}
}

func TestNewObjectKey(t *testing.T) {
	key, err := NewObjectKey(42, "img_abcdefghij0123456789", "png", time.Date(2026, 12, 2, 1, 0, 0, 0, time.UTC))
	require.NoError(t, err)
	assert.Equal(t, "42/2026/12/img_abcdefghij0123456789.png", key)
	_, err = NewObjectKey(0, "x", "png", time.Now())
	assert.ErrorIs(t, err, ErrInvalidKey)
	_, err = NewObjectKey(1, "../x", "png", time.Now())
	assert.ErrorIs(t, err, ErrInvalidKey)
}

func TestLocalStore(t *testing.T) {
	ctx := context.Background()
	root := filepath.Join(t.TempDir(), "store")
	store, err := NewLocalStore(root)
	require.NoError(t, err)
	key := "5/2026/12/img_aaaaaaaaaaaaaaaaaaaa.png"

	require.NoError(t, store.Put(ctx, key, strings.NewReader("hello"), 5, "image/png"))
	info, err := store.Stat(ctx, key)
	require.NoError(t, err)
	assert.Equal(t, int64(5), info.Size)
	reader, err := store.Open(ctx, key)
	require.NoError(t, err)
	data, _ := io.ReadAll(reader)
	_ = reader.Close()
	assert.Equal(t, "hello", string(data))

	// Overwrite replaces atomically and leaves no temporary files behind.
	require.NoError(t, store.Put(ctx, key, strings.NewReader("hello world"), -1, ""))
	entries, err := os.ReadDir(filepath.Dir(filepath.Join(root, filepath.FromSlash(key))))
	require.NoError(t, err)
	require.Len(t, entries, 1)
	if runtime.GOOS != "windows" {
		fileInfo, _ := os.Stat(filepath.Join(root, filepath.FromSlash(key)))
		assert.Equal(t, os.FileMode(0o600), fileInfo.Mode().Perm())
		dirInfo, _ := os.Stat(filepath.Join(root, "5"))
		assert.Equal(t, os.FileMode(0o700), dirInfo.Mode().Perm())
	}

	// A failed or mismatched write keeps the previous object and cleans up.
	require.ErrorIs(t, store.Put(ctx, key, strings.NewReader("abc"), 10, ""), ErrSizeMatch)
	reader, _ = store.Open(ctx, key)
	data, _ = io.ReadAll(reader)
	_ = reader.Close()
	assert.Equal(t, "hello world", string(data))
	entries, _ = os.ReadDir(filepath.Dir(filepath.Join(root, filepath.FromSlash(key))))
	assert.Len(t, entries, 1)

	// Path traversal and foreign keys never touch the filesystem.
	for _, bad := range []string{"../escape.png", "5/../../escape.png", "/etc/passwd", "5/2026/12/a.png/../../../x.png"} {
		assert.ErrorIs(t, store.Put(ctx, bad, strings.NewReader("x"), 1, ""), ErrInvalidKey, bad)
		_, err := store.Open(ctx, bad)
		assert.ErrorIs(t, err, ErrInvalidKey, bad)
		assert.ErrorIs(t, store.Delete(ctx, bad), ErrInvalidKey, bad)
	}
	_, err = os.Stat(filepath.Join(filepath.Dir(root), "escape.png"))
	assert.True(t, os.IsNotExist(err))

	// Delete is idempotent; reads of missing objects are ErrNotFound.
	require.NoError(t, store.Delete(ctx, key))
	require.NoError(t, store.Delete(ctx, key))
	_, err = store.Open(ctx, key)
	assert.ErrorIs(t, err, ErrNotFound)
	_, err = store.Stat(ctx, key)
	assert.ErrorIs(t, err, ErrNotFound)

	canceled, cancel := context.WithCancel(ctx)
	cancel()
	assert.Error(t, store.Put(canceled, "5/2026/12/b.png", strings.NewReader("x"), 1, ""))
	_, err = NewLocalStore(" ")
	assert.Error(t, err)
}

type fakeS3 struct {
	mu      sync.Mutex
	objects map[string][]byte
	seen    []*http.Request
}

func newFakeS3(t *testing.T) (*fakeS3, *httptest.Server) {
	t.Helper()
	fake := &fakeS3{objects: map[string][]byte{}}
	server := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		fake.mu.Lock()
		defer fake.mu.Unlock()
		fake.seen = append(fake.seen, r.Clone(context.Background()))
		if !strings.HasPrefix(r.Header.Get("Authorization"), "AWS4-HMAC-SHA256 Credential=AKID/") {
			w.WriteHeader(http.StatusForbidden)
			return
		}
		path := r.URL.Path
		switch r.Method {
		case http.MethodPut:
			body, _ := io.ReadAll(r.Body)
			fake.objects[path] = body
			w.WriteHeader(http.StatusOK)
		case http.MethodGet, http.MethodHead:
			body, ok := fake.objects[path]
			if !ok {
				w.WriteHeader(http.StatusNotFound)
				return
			}
			w.Header().Set("Content-Length", strconv.Itoa(len(body)))
			if r.Method == http.MethodGet {
				_, _ = w.Write(body)
			}
		case http.MethodDelete:
			delete(fake.objects, path)
			w.WriteHeader(http.StatusNoContent)
		}
	}))
	t.Cleanup(server.Close)
	return fake, server
}

func TestS3Store(t *testing.T) {
	ctx := context.Background()
	fake, server := newFakeS3(t)
	store, err := NewS3Store(S3Config{
		Endpoint: server.URL, Region: "auto", Bucket: "bucket", Prefix: "/studio/",
		AccessKeyID: "AKID", SecretAccessKey: "super-secret-value", ForcePathStyle: true,
	}, server.Client())
	require.NoError(t, err)
	key := "5/2026/12/img_aaaaaaaaaaaaaaaaaaaa.png"

	require.NoError(t, store.Put(ctx, key, strings.NewReader("pngdata"), 7, "image/png"))
	assert.Equal(t, []byte("pngdata"), fake.objects["/bucket/studio/"+key])
	put := fake.seen[0]
	assert.Contains(t, put.Header.Get("Authorization"), "/auto/s3/aws4_request")
	assert.NotEmpty(t, put.Header.Get("X-Amz-Content-Sha256"))
	assert.NotContains(t, put.Header.Get("Authorization"), "super-secret-value")
	assert.Equal(t, "image/png", put.Header.Get("Content-Type"))

	info, err := store.Stat(ctx, key)
	require.NoError(t, err)
	assert.Equal(t, int64(7), info.Size)
	reader, err := store.Open(ctx, key)
	require.NoError(t, err)
	data, _ := io.ReadAll(reader)
	_ = reader.Close()
	assert.Equal(t, "pngdata", string(data))

	require.NoError(t, store.Delete(ctx, key))
	require.NoError(t, store.Delete(ctx, key))
	_, err = store.Open(ctx, key)
	assert.ErrorIs(t, err, ErrNotFound)

	require.ErrorIs(t, store.Put(ctx, "../x.png", strings.NewReader("x"), 1, ""), ErrInvalidKey)
	require.ErrorIs(t, store.Put(ctx, key, strings.NewReader("abc"), 9, ""), ErrSizeMatch)
}

func TestS3StoreErrorsLeakNothing(t *testing.T) {
	ctx := context.Background()
	_, server := newFakeS3(t)
	denied, err := NewS3Store(S3Config{Endpoint: server.URL, Bucket: "bucket", AccessKeyID: "other", SecretAccessKey: "s3cr3t-xyz", ForcePathStyle: true}, server.Client())
	require.NoError(t, err)
	err = denied.Put(ctx, "5/2026/12/a.png", strings.NewReader("x"), 1, "")
	assert.ErrorIs(t, err, ErrAccess)

	// Unreachable endpoint: the error is generic and carries no address.
	closed := httptest.NewServer(http.NotFoundHandler())
	address := closed.URL
	closed.Close()
	down, err := NewS3Store(S3Config{Endpoint: address, Bucket: "bucket", AccessKeyID: "AKID", SecretAccessKey: "s3cr3t-xyz", ForcePathStyle: true}, http.DefaultClient)
	require.NoError(t, err)
	err = down.Put(ctx, "5/2026/12/a.png", strings.NewReader("x"), 1, "")
	require.ErrorIs(t, err, ErrUnavailable)
	assert.NotContains(t, err.Error(), strings.TrimPrefix(address, "http://"))
	assert.NotContains(t, err.Error(), "s3cr3t-xyz")

	_, err = NewS3Store(S3Config{Bucket: "", AccessKeyID: "a", SecretAccessKey: "b"}, http.DefaultClient)
	assert.Error(t, err)
	_, err = NewS3Store(S3Config{Endpoint: "ftp://x", Bucket: "b", AccessKeyID: "a", SecretAccessKey: "b"}, http.DefaultClient)
	assert.Error(t, err)
}

func TestS3ObjectURLStyles(t *testing.T) {
	pathStyle, err := NewS3Store(S3Config{Endpoint: "https://minio.example.com:9000", Bucket: "b", Prefix: "p", AccessKeyID: "a", SecretAccessKey: "s", ForcePathStyle: true}, http.DefaultClient)
	require.NoError(t, err)
	got, err := pathStyle.objectURL("1/2026/12/a.png")
	require.NoError(t, err)
	assert.Equal(t, "https://minio.example.com:9000/b/p/1/2026/12/a.png", got)

	virtual, err := NewS3Store(S3Config{Bucket: "b", Region: "eu-west-1", AccessKeyID: "a", SecretAccessKey: "s"}, http.DefaultClient)
	require.NoError(t, err)
	got, err = virtual.objectURL("1/2026/12/a.png")
	require.NoError(t, err)
	assert.Equal(t, "https://b.s3.eu-west-1.amazonaws.com/1/2026/12/a.png", got)
}

func TestInspect(t *testing.T) {
	webpBytes, err := base64.StdEncoding.DecodeString(tinyWebPBase64)
	require.NoError(t, err)

	tests := []struct {
		name   string
		data   []byte
		format string
		w, h   int
	}{
		{"png", makePNG(t, 30, 20, 255), FormatPNG, 30, 20},
		{"jpeg", makeJPEG(t, 16, 12), FormatJPEG, 16, 12},
		{"webp", webpBytes, FormatWebP, 1, 1},
	}
	for _, tc := range tests {
		info, err := Inspect(tc.data)
		require.NoError(t, err, tc.name)
		assert.Equal(t, ImageInfo{Format: tc.format, Width: tc.w, Height: tc.h}, info, tc.name)
	}

	var gifBuf bytes.Buffer
	require.NoError(t, gif.Encode(&gifBuf, image.NewPaletted(image.Rect(0, 0, 2, 2), color.Palette{color.Black, color.White}), nil))
	rejected := map[string][]byte{
		"svg":           []byte(`<svg xmlns="http://www.w3.org/2000/svg" width="10" height="10"></svg>`),
		"svg with xml":  []byte("<?xml version=\"1.0\"?><svg/>"),
		"gif":           gifBuf.Bytes(),
		"html":          []byte("<html><script>alert(1)</script></html>"),
		"empty":         nil,
		"short":         []byte("\x89PNG"),
		"riff not webp": []byte("RIFF\x00\x00\x00\x00WAVEfmt "),
	}
	for name, data := range rejected {
		_, err := Inspect(data)
		assert.ErrorIs(t, err, ErrUnsupportedFormat, name)
	}

	// Magic bytes win over any file name or declared type; broken bodies fail.
	pngBytes := makePNG(t, 30, 20, 255)
	_, err = Inspect(pngBytes[:20])
	assert.ErrorIs(t, err, ErrInvalidImage)
	_, err = Inspect(append([]byte("\x89PNG\r\n\x1a\n"), bytes.Repeat([]byte{0}, 40)...))
	assert.ErrorIs(t, err, ErrInvalidImage)
}

func TestInspectDimensionLimits(t *testing.T) {
	// The PNG header alone declares the size, so no pixel data is allocated.
	header := func(width, height int) []byte {
		var buf bytes.Buffer
		buf.WriteString("\x89PNG\r\n\x1a\n")
		chunk := make([]byte, 13)
		put := func(off, v int) {
			chunk[off], chunk[off+1], chunk[off+2], chunk[off+3] = byte(v>>24), byte(v>>16), byte(v>>8), byte(v)
		}
		put(0, width)
		put(4, height)
		chunk[8], chunk[9] = 8, 6
		buf.Write([]byte{0, 0, 0, 13})
		buf.WriteString("IHDR")
		buf.Write(chunk)
		crc := crc32.ChecksumIEEE(append([]byte("IHDR"), chunk...))
		buf.Write([]byte{byte(crc >> 24), byte(crc >> 16), byte(crc >> 8), byte(crc)})
		return buf.Bytes()
	}
	_, err := Inspect(header(8192, 2048)) // 16.7 MP, exactly the limit
	assert.NoError(t, err)
	_, err = Inspect(header(8193, 100))
	assert.ErrorIs(t, err, ErrImageTooLarge)
	_, err = Inspect(header(8192, 2049)) // over the pixel limit
	assert.ErrorIs(t, err, ErrImageTooLarge)
}

func TestThumbnail(t *testing.T) {
	out, w, h, err := Thumbnail(makePNG(t, 1024, 512, 255))
	require.NoError(t, err)
	assert.Equal(t, 512, w)
	assert.Equal(t, 256, h)
	cfg, err := jpeg.DecodeConfig(bytes.NewReader(out))
	require.NoError(t, err)
	assert.Equal(t, image.Point{X: 512, Y: 256}, image.Point{X: cfg.Width, Y: cfg.Height})

	out, w, h, err = Thumbnail(makePNG(t, 100, 300, 255))
	require.NoError(t, err)
	assert.Equal(t, 100, w, "images below the edge keep their size")
	assert.Equal(t, 300, h)
	_ = out

	_, w, h, err = Thumbnail(makePNG(t, 400, 1500, 255))
	require.NoError(t, err)
	assert.Equal(t, 136, w)
	assert.Equal(t, 512, h)

	// Fully transparent pixels flatten to white, not black.
	out, _, _, err = Thumbnail(makePNG(t, 8, 8, 0))
	require.NoError(t, err)
	decoded, err := jpeg.Decode(bytes.NewReader(out))
	require.NoError(t, err)
	r, g, b, _ := decoded.At(4, 4).RGBA()
	assert.Greater(t, r>>8, uint32(240))
	assert.Greater(t, g>>8, uint32(240))
	assert.Greater(t, b>>8, uint32(240))

	// Truncated pixel data is rejected even though the header is valid.
	full := makePNG(t, 64, 64, 255)
	_, _, _, err = Thumbnail(full[:len(full)/2])
	assert.True(t, errors.Is(err, ErrInvalidImage))
	_, _, _, err = Thumbnail([]byte("<svg/>"))
	assert.ErrorIs(t, err, ErrUnsupportedFormat)
}
