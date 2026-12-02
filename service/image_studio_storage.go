package service

import (
	"context"
	"crypto/rand"
	"encoding/hex"
	"errors"
	"fmt"
	"io"
	"io/fs"
	"regexp"
	"strings"
	"sync/atomic"
	"time"

	"github.com/QuantumNous/new-api/service/imagestore"
	"github.com/QuantumNous/new-api/setting/operation_setting"
)

var imageSamplePathPattern = regexp.MustCompile(`^/image-samples/[a-z0-9-]+\.webp$`)

var imageSampleFS atomic.Pointer[fs.FS]

// SetImageSampleFS gives the image studio read access to the embedded
// frontend build (rooted at web/dist) so same-site sample images can be used
// as edit sources.
func SetImageSampleFS(fsys fs.FS) {
	imageSampleFS.Store(&fsys)
}

// ReadImageSample reads an embedded sample image. Only paths shaped like
// /image-samples/<name>.webp are served; every other path is refused.
func ReadImageSample(urlPath string, maxBytes int64) ([]byte, error) {
	if !imageSamplePathPattern.MatchString(urlPath) {
		return nil, imagestore.ErrInvalidKey
	}
	fsysPtr := imageSampleFS.Load()
	if fsysPtr == nil {
		return nil, imagestore.ErrNotFound
	}
	file, err := (*fsysPtr).Open(strings.TrimPrefix(urlPath, "/"))
	if err != nil {
		return nil, imagestore.ErrNotFound
	}
	defer file.Close()
	data, err := io.ReadAll(io.LimitReader(file, maxBytes+1))
	if err != nil {
		return nil, imagestore.ErrUnavailable
	}
	if int64(len(data)) > maxBytes {
		return nil, imagestore.ErrTooLarge
	}
	return data, nil
}

// ImageStudioStorageDriver returns the driver used for new writes.
func ImageStudioStorageDriver() string {
	if operation_setting.GetImageStudioSetting().StorageDriver == operation_setting.ImageStudioStorageS3 {
		return operation_setting.ImageStudioStorageS3
	}
	return operation_setting.ImageStudioStorageLocal
}

// ImageStudioS3SecretConfigured reports whether a write-only S3 secret is set.
func ImageStudioS3SecretConfigured() bool {
	return operation_setting.GetImageStudioSetting().S3Secret != ""
}

// GetImageStore builds the driver named by a record's storage_driver from the
// current settings. S3 requests use the SSRF-protected HTTP client. Stores are
// cheap to build, so settings changes apply immediately.
func GetImageStore(driver string) (imagestore.Store, error) {
	setting := *operation_setting.GetImageStudioSetting()
	switch driver {
	case operation_setting.ImageStudioStorageLocal:
		return imagestore.NewLocalStore(setting.LocalDir)
	case operation_setting.ImageStudioStorageS3:
		return imagestore.NewS3Store(imagestore.S3Config{
			Endpoint:        setting.S3Endpoint,
			Region:          setting.S3Region,
			Bucket:          setting.S3Bucket,
			Prefix:          setting.S3Prefix,
			AccessKeyID:     setting.S3AccessKeyID,
			SecretAccessKey: setting.S3Secret,
			ForcePathStyle:  setting.S3ForcePathStyle,
		}, GetSSRFProtectedHTTPClient())
	}
	return nil, fmt.Errorf("unknown storage driver")
}

// Reasons returned by TestImageStorage; they carry no credentials or addresses.
const (
	ImageStorageTestNotConfigured = "not_configured"
	ImageStorageTestAccessDenied  = "access_denied"
	ImageStorageTestUnavailable   = "unavailable"
	ImageStorageTestVerifyFailed  = "verify_failed"
)

// TestImageStorage writes, reads back and deletes a random object on the
// active driver. It returns "" on success or one of the reasons above.
func TestImageStorage(ctx context.Context) string {
	store, err := GetImageStore(ImageStudioStorageDriver())
	if err != nil {
		return ImageStorageTestNotConfigured
	}
	ctx, cancel := context.WithTimeout(ctx, 20*time.Second)
	defer cancel()
	nonce := make([]byte, 8)
	if _, err := rand.Read(nonce); err != nil {
		return ImageStorageTestUnavailable
	}
	now := time.Now().UTC()
	key := fmt.Sprintf("storage-test/%04d/%02d/%s.bin", now.Year(), int(now.Month()), hex.EncodeToString(nonce))
	payload := []byte("image-studio-storage-test:" + hex.EncodeToString(nonce))
	if err := store.Put(ctx, key, strings.NewReader(string(payload)), int64(len(payload)), "application/octet-stream"); err != nil {
		return imageStorageTestReason(err)
	}
	// Always try to remove the probe object, even when reading it back fails.
	defer func() { _ = store.Delete(context.WithoutCancel(ctx), key) }()
	reader, err := store.Open(ctx, key)
	if err != nil {
		return imageStorageTestReason(err)
	}
	got, readErr := io.ReadAll(io.LimitReader(reader, int64(len(payload))+1))
	_ = reader.Close()
	if readErr != nil || string(got) != string(payload) {
		return ImageStorageTestVerifyFailed
	}
	if err := store.Delete(ctx, key); err != nil {
		return imageStorageTestReason(err)
	}
	return ""
}

func imageStorageTestReason(err error) string {
	switch {
	case errors.Is(err, imagestore.ErrAccess):
		return ImageStorageTestAccessDenied
	case errors.Is(err, imagestore.ErrNotFound), errors.Is(err, imagestore.ErrSizeMatch):
		return ImageStorageTestVerifyFailed
	}
	return ImageStorageTestUnavailable
}
