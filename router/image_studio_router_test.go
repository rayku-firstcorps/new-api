package router

import (
	"bytes"
	stdgzip "compress/gzip"
	"image"
	"image/color"
	"image/png"
	"io"
	"mime/multipart"
	"net/http"
	"net/http/httptest"
	"net/textproto"
	"os"
	"path/filepath"
	"strconv"
	"strings"
	"testing"

	"github.com/QuantumNous/new-api/common"
	"github.com/QuantumNous/new-api/model"
	"github.com/QuantumNous/new-api/setting/operation_setting"
	"github.com/gin-contrib/gzip"
	"github.com/gin-gonic/gin"
	"github.com/glebarez/sqlite"
	"github.com/stretchr/testify/assert"
	"github.com/stretchr/testify/require"
	"gorm.io/driver/mysql"
	"gorm.io/driver/postgres"
	"gorm.io/gorm"
)

// imageStudioHarness drives the real /api/images route table (handlers, rate
// limits, gzip exclusion) with a stand-in for session authentication that
// trusts the X-Test-User header. Storage is a temporary local directory.
type imageStudioHarness struct {
	t      *testing.T
	engine *gin.Engine
	dir    string
}

func newImageStudioHarness(t *testing.T) *imageStudioHarness {
	t.Helper()
	gin.SetMode(gin.TestMode)
	dialect := common.DatabaseTypeSQLite
	var driver gorm.Dialector = sqlite.Open("file:" + t.TempDir() + "/image-studio.db?_pragma=busy_timeout(10000)")
	switch os.Getenv("TEST_MAINLAND_DB") {
	case "mysql":
		dialect, driver = common.DatabaseTypeMySQL, mysql.Open(os.Getenv("TEST_MYSQL_DSN"))
	case "postgres":
		dialect, driver = common.DatabaseTypePostgreSQL, postgres.Open(os.Getenv("TEST_POSTGRES_DSN"))
	}
	db, err := gorm.Open(driver, &gorm.Config{})
	require.NoError(t, err)
	sqlDB, err := db.DB()
	require.NoError(t, err)
	tables := []any{&model.UserImage{}, &model.ImageLink{}, &model.ImageCanvas{}, &model.ImageCanvasItem{}, &model.ImageCanvasState{}, &model.ImageJob{}, &model.ImageGenerationTemplate{}}
	require.NoError(t, db.AutoMigrate(tables...))
	for _, table := range tables {
		require.NoError(t, db.Session(&gorm.Session{AllowGlobalUpdate: true}).Delete(table).Error)
	}

	previousDB, previousMain, previousLog := model.DB, common.MainDatabaseType(), common.LogDatabaseType()
	restoreOptions := swapHeaderNavOption()
	previousSetting, previousUploadLimit, previousRedis := *operation_setting.GetImageStudioSetting(), common.UploadRateLimitNum, common.RedisEnabled
	setImagesModule(`{"images":{"enabled":true,"requireAuth":false}}`)
	common.RedisEnabled = false // in-memory rate limiters
	model.DB = db
	common.SetDatabaseTypes(dialect, previousLog)
	common.UploadRateLimitNum = 1000
	dir := t.TempDir()
	setting := operation_setting.GetImageStudioSetting()
	setting.StorageDriver, setting.LocalDir = operation_setting.ImageStudioStorageLocal, dir
	setting.MaxUploadBytes, setting.MaxImagesPerUser = 1<<20, 5000
	t.Cleanup(func() {
		model.DB = previousDB
		common.SetDatabaseTypes(previousMain, previousLog)
		common.UploadRateLimitNum, common.RedisEnabled = previousUploadLimit, previousRedis
		*operation_setting.GetImageStudioSetting() = previousSetting
		restoreOptions()
		require.NoError(t, sqlDB.Close())
	})

	engine := gin.New()
	api := engine.Group("/api")
	api.Use(gzip.Gzip(gzip.DefaultCompression, gzip.WithExcludedPathsRegexs([]string{imageFileGzipExclusion})))
	registerImageStudioRoutes(api, func(c *gin.Context) {
		id, _ := strconv.Atoi(c.GetHeader("X-Test-User"))
		if id <= 0 {
			c.AbortWithStatus(http.StatusUnauthorized)
			return
		}
		c.Set("id", id)
		c.Next()
	})
	return &imageStudioHarness{t: t, engine: engine, dir: dir}
}

// swapHeaderNavOption snapshots the option map and returns the function that restores it.
func swapHeaderNavOption() func() {
	common.OptionMapRWMutex.Lock()
	defer common.OptionMapRWMutex.Unlock()
	previous := common.OptionMap
	common.OptionMap = map[string]string{}
	return func() {
		common.OptionMapRWMutex.Lock()
		common.OptionMap = previous
		common.OptionMapRWMutex.Unlock()
	}
}

func setImagesModule(raw string) {
	common.OptionMapRWMutex.Lock()
	common.OptionMap["HeaderNavModules"] = raw
	common.OptionMapRWMutex.Unlock()
}

func (h *imageStudioHarness) do(user int, method, target string, body any, headers ...string) (*httptest.ResponseRecorder, map[string]any) {
	h.t.Helper()
	var reader *bytes.Reader
	if raw, ok := body.([]byte); ok {
		reader = bytes.NewReader(raw)
	} else if body != nil {
		encoded, err := common.Marshal(body)
		require.NoError(h.t, err)
		reader = bytes.NewReader(encoded)
	} else {
		reader = bytes.NewReader(nil)
	}
	req := httptest.NewRequest(method, target, reader)
	req.Header.Set("Accept-Encoding", "gzip")
	if body != nil {
		req.Header.Set("Content-Type", "application/json")
	}
	if user > 0 {
		req.Header.Set("X-Test-User", strconv.Itoa(user))
	}
	for i := 0; i+1 < len(headers); i += 2 {
		req.Header.Set(headers[i], headers[i+1])
	}
	rec := httptest.NewRecorder()
	h.engine.ServeHTTP(rec, req)
	var parsed map[string]any
	if strings.HasPrefix(rec.Header().Get("Content-Type"), "application/json") {
		if rec.Header().Get("Content-Encoding") == "gzip" {
			unzipped, err := stdgzip.NewReader(rec.Body)
			require.NoError(h.t, err)
			plain, err := io.ReadAll(unzipped)
			require.NoError(h.t, err)
			rec.Body = bytes.NewBuffer(plain)
		}
		require.NoError(h.t, common.Unmarshal(rec.Body.Bytes(), &parsed), rec.Body.String())
	}
	return rec, parsed
}

func (h *imageStudioHarness) upload(user int, filename string, data []byte) (*httptest.ResponseRecorder, map[string]any) {
	h.t.Helper()
	var body bytes.Buffer
	writer := multipart.NewWriter(&body)
	part, err := writer.CreatePart(textproto.MIMEHeader{
		"Content-Disposition": {`form-data; name="file"; filename="` + filename + `"`},
		"Content-Type":        {"image/png"},
	})
	require.NoError(h.t, err)
	_, err = part.Write(data)
	require.NoError(h.t, err)
	require.NoError(h.t, writer.Close())
	return h.do(user, http.MethodPost, "/api/images/uploads", body.Bytes(), "Content-Type", writer.FormDataContentType())
}

func samplePNG(t *testing.T, width, height int, shade uint8) []byte {
	t.Helper()
	img := image.NewRGBA(image.Rect(0, 0, width, height))
	for y := range height {
		for x := range width {
			img.Set(x, y, color.RGBA{R: shade, G: uint8(x), B: uint8(y), A: 255})
		}
	}
	var buf bytes.Buffer
	require.NoError(t, png.Encode(&buf, img))
	return buf.Bytes()
}

func dataOf(t *testing.T, body map[string]any) map[string]any {
	t.Helper()
	data, ok := body["data"].(map[string]any)
	require.True(t, ok, "response has no data object: %v", body)
	return data
}

func assertImageError(t *testing.T, rec *httptest.ResponseRecorder, body map[string]any, status int, code string) {
	t.Helper()
	assert.Equal(t, status, rec.Code, rec.Body.String())
	assert.Equal(t, false, body["success"])
	assert.Equal(t, code, body["code"])
	assert.NotEmpty(t, body["message_key"], "the message is an English key the console translates")
}

func TestImageStudioRoutesRequireSession(t *testing.T) {
	h := newImageStudioHarness(t)
	for _, route := range [][2]string{
		{"GET", "/api/images"}, {"GET", "/api/images/img_aaaaaaaaaaaaaaaaaaaa"}, {"PATCH", "/api/images/img_aaaaaaaaaaaaaaaaaaaa"},
		{"GET", "/api/images/img_aaaaaaaaaaaaaaaaaaaa/file"}, {"GET", "/api/images/img_aaaaaaaaaaaaaaaaaaaa/thumb"},
		{"POST", "/api/images/uploads"}, {"POST", "/api/images/delete"},
		{"GET", "/api/images/links"}, {"POST", "/api/images/links"}, {"DELETE", "/api/images/links"},
		{"GET", "/api/images/canvases"}, {"GET", "/api/images/canvases/active"}, {"POST", "/api/images/canvases"},
		{"GET", "/api/images/canvases/cnv_aaaaaaaaaaaaaaaaaaaa"}, {"PATCH", "/api/images/canvases/cnv_aaaaaaaaaaaaaaaaaaaa"},
		{"DELETE", "/api/images/canvases/cnv_aaaaaaaaaaaaaaaaaaaa"}, {"POST", "/api/images/canvases/cnv_aaaaaaaaaaaaaaaaaaaa/activate"},
		{"POST", "/api/images/canvases/cnv_aaaaaaaaaaaaaaaaaaaa/items"},
		{"DELETE", "/api/images/canvases/cnv_aaaaaaaaaaaaaaaaaaaa/items/img_aaaaaaaaaaaaaaaaaaaa"},
		{"PUT", "/api/images/canvases/cnv_aaaaaaaaaaaaaaaaaaaa/positions"},
	} {
		rec, _ := h.do(0, route[0], route[1], nil)
		assert.Equal(t, http.StatusUnauthorized, rec.Code, route[0]+" "+route[1])
	}
}

func TestImageStudioStoringRoutesNeedTheImagesModule(t *testing.T) {
	h := newImageStudioHarness(t)
	const alice = 1
	rec, body := h.upload(alice, "a.png", samplePNG(t, 8, 8, 1))
	require.Equal(t, http.StatusCreated, rec.Code, rec.Body.String())
	id := dataOf(t, body)["public_id"].(string)

	// Switched off: nothing new can be stored, but the user can still read and delete.
	setImagesModule(`{"images":{"enabled":false,"requireAuth":false}}`)
	rec, body = h.upload(alice, "b.png", samplePNG(t, 8, 8, 2))
	assertImageError(t, rec, body, http.StatusForbidden, "IMAGE_MODULE_DISABLED")
	for _, route := range [][2]string{{"POST", "/api/images/links"}, {"POST", "/api/images/canvases"}, {"POST", "/api/images/canvases/cnv_aaaaaaaaaaaaaaaaaaaa/items"}} {
		rec, body = h.do(alice, route[0], route[1], map[string]any{})
		assertImageError(t, rec, body, http.StatusForbidden, "IMAGE_MODULE_DISABLED")
	}
	rec, _ = h.do(alice, http.MethodGet, "/api/images/"+id, nil)
	assert.Equal(t, http.StatusOK, rec.Code)
	rec, _ = h.do(alice, http.MethodPost, "/api/images/delete", map[string]any{"ids": []string{id}})
	assert.Equal(t, http.StatusOK, rec.Code, "deleting stays possible while the module is off")
}

func TestImageStudioLibraryAPI(t *testing.T) {
	h := newImageStudioHarness(t)
	const alice, bob = 1, 2
	pngBytes := samplePNG(t, 64, 48, 10)

	// Upload: stored, deduplicated, validated by content.
	rec, body := h.upload(alice, "a.png", pngBytes)
	require.Equal(t, http.StatusCreated, rec.Code, rec.Body.String())
	image := dataOf(t, body)
	id, _ := image["public_id"].(string)
	assert.Regexp(t, `^img_[a-z0-9]{20}$`, id)
	assert.Equal(t, "upload", image["kind"])
	assert.EqualValues(t, 64, image["width"])
	assert.EqualValues(t, 48, image["height"])
	assert.Equal(t, "png", image["format"])
	assert.Equal(t, "/api/images/"+id+"/file", image["file_url"])
	assert.Equal(t, "/api/images/"+id+"/thumb", image["thumb_url"])
	assert.Equal(t, []any{}, image["source_refs"])
	assert.Nil(t, image["quota"])
	for _, secret := range []string{"storage", "sha256", "user_id", "using_group", "\"id\""} {
		assert.NotContains(t, rec.Body.String(), secret)
	}
	assert.Contains(t, rec.Header().Get("Cache-Control"), "no-store")

	rec, body = h.upload(alice, "again.png", pngBytes)
	require.Equal(t, http.StatusOK, rec.Code)
	assert.Equal(t, id, dataOf(t, body)["public_id"], "the same bytes return the existing image")
	rec, body = h.upload(bob, "a.png", pngBytes)
	require.Equal(t, http.StatusCreated, rec.Code)
	bobsID, _ := dataOf(t, body)["public_id"].(string)
	assert.NotEqual(t, id, bobsID)

	svg := []byte(`<svg xmlns="http://www.w3.org/2000/svg"><script>alert(1)</script></svg>`)
	rec, body = h.upload(alice, "a.png", svg)
	assertImageError(t, rec, body, http.StatusUnprocessableEntity, "IMAGE_UNSUPPORTED_FILE")
	rec, body = h.upload(alice, "a.png", pngBytes[:len(pngBytes)/2])
	assertImageError(t, rec, body, http.StatusUnprocessableEntity, "IMAGE_UNSUPPORTED_FILE")
	rec, body = h.upload(alice, "a.png", []byte("GIF89a......"))
	assertImageError(t, rec, body, http.StatusUnprocessableEntity, "IMAGE_UNSUPPORTED_FILE")
	operation_setting.GetImageStudioSetting().MaxUploadBytes = 1024
	rec, body = h.upload(alice, "big.png", append(bytes.Clone(pngBytes), make([]byte, 2048)...))
	assertImageError(t, rec, body, http.StatusRequestEntityTooLarge, "IMAGE_FILE_TOO_LARGE")
	operation_setting.GetImageStudioSetting().MaxUploadBytes = 1 << 20
	rec, body = h.do(alice, http.MethodPost, "/api/images/uploads", []byte("not multipart"), "Content-Type", "text/plain")
	assertImageError(t, rec, body, http.StatusUnprocessableEntity, "IMAGE_INVALID")

	// Reads are scoped to the owner: another user's image is a 404 everywhere.
	for _, path := range []string{"/api/images/" + id, "/api/images/" + id + "/file", "/api/images/" + id + "/thumb"} {
		rec, body = h.do(bob, http.MethodGet, path, nil)
		assertImageError(t, rec, body, http.StatusNotFound, "IMAGE_NOT_FOUND")
	}
	rec, body = h.do(bob, http.MethodPatch, "/api/images/"+id, map[string]any{"favorite": true})
	assertImageError(t, rec, body, http.StatusNotFound, "IMAGE_NOT_FOUND")
	for _, hostile := range []string{"img_../../etc/passwd", "IMG_" + strings.ToUpper(id[4:]), strings.ToUpper(id), id + "%00", "img_%27%20OR%201=1", "tpl_1"} {
		rec, body = h.do(alice, http.MethodGet, "/api/images/"+hostile, nil)
		assert.Equal(t, http.StatusNotFound, rec.Code, hostile)
		rec, _ = h.do(alice, http.MethodGet, "/api/images/"+hostile+"/file", nil)
		assert.Equal(t, http.StatusNotFound, rec.Code, hostile)
	}

	// The file: content type from the record, nosniff, private cache, no gzip.
	rec, _ = h.do(alice, http.MethodGet, "/api/images/"+id+"/file", nil)
	require.Equal(t, http.StatusOK, rec.Code)
	assert.Equal(t, "image/png", rec.Header().Get("Content-Type"))
	assert.Equal(t, "nosniff", rec.Header().Get("X-Content-Type-Options"))
	assert.Equal(t, "private, no-cache", rec.Header().Get("Cache-Control"), "revalidate so a deleted image stops being served")
	etag := rec.Header().Get("ETag")
	require.NotEmpty(t, etag)
	cached, _ := h.do(alice, http.MethodGet, "/api/images/"+id+"/file", nil, "If-None-Match", etag)
	assert.Equal(t, http.StatusNotModified, cached.Code)
	assert.Empty(t, cached.Body.Bytes())
	other, _ := h.do(bob, http.MethodGet, "/api/images/"+id+"/file", nil, "If-None-Match", etag)
	assert.Equal(t, http.StatusNotFound, other.Code, "a validator never reveals another user's image")
	assert.Empty(t, rec.Header().Get("Content-Encoding"), "image files are not gzipped")
	assert.Empty(t, rec.Header().Get("Content-Disposition"))
	assert.Equal(t, pngBytes, rec.Body.Bytes())
	rec, _ = h.do(alice, http.MethodGet, "/api/images/"+id+"/file?download=1", nil)
	assert.Equal(t, `attachment; filename="image-`+id+`.png"`, rec.Header().Get("Content-Disposition"))
	rec, _ = h.do(alice, http.MethodGet, "/api/images/"+id+"/thumb", nil)
	require.Equal(t, http.StatusOK, rec.Code)
	assert.Equal(t, "image/jpeg", rec.Header().Get("Content-Type"))
	assert.Empty(t, rec.Header().Get("Content-Encoding"))
	assert.Equal(t, []byte{0xFF, 0xD8, 0xFF}, rec.Body.Bytes()[:3])

	// A missing object behind an existing row is a 404, not a crash.
	require.NoError(t, os.RemoveAll(filepath.Join(h.dir, strconv.Itoa(bob))))
	rec, body = h.do(bob, http.MethodGet, "/api/images/"+bobsID+"/file", nil)
	assertImageError(t, rec, body, http.StatusNotFound, "IMAGE_NOT_FOUND")

	// Favourite, list, filters and validation.
	rec, body = h.do(alice, http.MethodPatch, "/api/images/"+id, map[string]any{"favorite": true})
	require.Equal(t, http.StatusOK, rec.Code)
	assert.Equal(t, true, dataOf(t, body)["favorite"])
	rec, body = h.do(alice, http.MethodPatch, "/api/images/"+id, map[string]any{})
	assertImageError(t, rec, body, http.StatusUnprocessableEntity, "IMAGE_INVALID")
	rec, body = h.do(alice, http.MethodGet, "/api/images?favorite=1&kind=upload&sort=oldest&limit=5", nil)
	require.Equal(t, http.StatusOK, rec.Code)
	data := dataOf(t, body)
	assert.Len(t, data["items"], 1)
	assert.Nil(t, data["next_cursor"])
	for _, query := range []string{"limit=0", "limit=61", "limit=x", "sort=sideways", "kind=video", "favorite=maybe", "from=-1", "to=abc", "cursor=%24%24", "request_id=a%20b"} {
		rec, body = h.do(alice, http.MethodGet, "/api/images?"+query, nil)
		assertImageError(t, rec, body, http.StatusUnprocessableEntity, "IMAGE_INVALID")
	}
	rec, body = h.do(alice, http.MethodGet, "/api/images?request_id=nothing-here", nil)
	require.Equal(t, http.StatusOK, rec.Code)
	assert.Empty(t, dataOf(t, body)["items"])

	// refs: exact lookup in request order, templates included, foreign ids left out.
	wide, tall := 1536, 1024
	require.NoError(t, model.DB.Create(&model.ImageGenerationTemplate{Id: 5, Title: "Showcase", Prompt: "a public prompt", ImageUrl: "/image-samples/lighthouse.webp", ThumbUrl: "/image-samples/lighthouse-thumb.webp", Width: &wide, Height: &tall, Model: "sample-model", Visible: true}).Error)
	rec, body = h.do(alice, http.MethodGet, "/api/images?refs=tpl_5,"+id+","+bobsID+",tpl_99&favorite=0&kind=edit", nil)
	require.Equal(t, http.StatusOK, rec.Code, rec.Body.String())
	items, _ := dataOf(t, body)["items"].([]any)
	require.Len(t, items, 2, "refs ignore the other filters and skip unknown or foreign references")
	assert.Equal(t, "tpl_5", items[0].(map[string]any)["public_id"])
	assert.Equal(t, "showcase", items[0].(map[string]any)["kind"])
	assert.Equal(t, "/image-samples/lighthouse.webp", items[0].(map[string]any)["file_url"])
	assert.Equal(t, "/image-samples/lighthouse-thumb.webp", items[0].(map[string]any)["thumb_url"])
	assert.EqualValues(t, 1536, items[0].(map[string]any)["width"], "a template keeps its real size, not a square default")
	assert.EqualValues(t, 1024, items[0].(map[string]any)["height"])
	assert.Equal(t, "sample-model", items[0].(map[string]any)["model"])
	assert.Equal(t, id, items[1].(map[string]any)["public_id"])
	tooMany := make([]string, model.ImageRefsLookupMax+1)
	for i := range tooMany {
		tooMany[i] = "tpl_" + strconv.Itoa(i+1)
	}
	rec, body = h.do(alice, http.MethodGet, "/api/images?refs="+strings.Join(tooMany, ","), nil)
	assertImageError(t, rec, body, http.StatusUnprocessableEntity, "IMAGE_INVALID")
	for _, refs := range []string{"", id + ",,", "img_bad", id + ",tpl_x"} {
		rec, body = h.do(alice, http.MethodGet, "/api/images?refs="+refs, nil)
		assertImageError(t, rec, body, http.StatusUnprocessableEntity, "IMAGE_INVALID")
	}

	// Links.
	second := dataOf(t, func() map[string]any { _, b := h.upload(alice, "b.png", samplePNG(t, 20, 20, 50)); return b }())["public_id"].(string)
	third := dataOf(t, func() map[string]any { _, b := h.upload(alice, "c.png", samplePNG(t, 20, 20, 60)); return b }())["public_id"].(string)
	post := func(from, to string) (*httptest.ResponseRecorder, map[string]any) {
		return h.do(alice, http.MethodPost, "/api/images/links", map[string]any{"from_ref": from, "to_ref": to})
	}
	rec, body = post(id, second)
	require.Equal(t, http.StatusOK, rec.Code, rec.Body.String())
	assert.Equal(t, []any{id}, dataOf(t, body)["source_refs"])
	rec, body = post(id, second)
	assertImageError(t, rec, body, http.StatusUnprocessableEntity, "IMAGE_LINK_DUPLICATE")
	rec, body = post(id, id)
	assertImageError(t, rec, body, http.StatusUnprocessableEntity, "IMAGE_LINK_SELF")
	rec, body = post(second, id)
	assertImageError(t, rec, body, http.StatusUnprocessableEntity, "IMAGE_LINK_CYCLE")
	rec, body = post(id, bobsID)
	assertImageError(t, rec, body, http.StatusUnprocessableEntity, "IMAGE_LINK_UNKNOWN")
	rec, body = post("tpl_5", third)
	require.Equal(t, http.StatusOK, rec.Code)
	rec, body = h.do(alice, http.MethodPost, "/api/images/links", map[string]any{"from_ref": "nonsense", "to_ref": id})
	assertImageError(t, rec, body, http.StatusUnprocessableEntity, "IMAGE_INVALID")
	rec, body = h.do(alice, http.MethodGet, "/api/images/links?refs="+second+","+third, nil)
	require.Equal(t, http.StatusOK, rec.Code)
	assert.Len(t, dataOf(t, body)["links"], 2)
	rec, body = h.do(alice, http.MethodGet, "/api/images?refs="+second, nil)
	items, _ = dataOf(t, body)["items"].([]any)
	assert.Equal(t, []any{id}, items[0].(map[string]any)["source_refs"])
	rec, body = h.do(alice, http.MethodDelete, "/api/images/links?from_ref="+id+"&to_ref="+second, nil)
	require.Equal(t, http.StatusOK, rec.Code)
	assert.Equal(t, []any{}, dataOf(t, body)["source_refs"])
	rec, _ = h.do(alice, http.MethodDelete, "/api/images/links?from_ref="+id+"&to_ref="+second, nil)
	assert.Equal(t, http.StatusOK, rec.Code, "deleting a missing link succeeds")

	// Delete: files, links and canvas membership go; foreign ids are ignored.
	rec, body = h.do(alice, http.MethodGet, "/api/images/canvases/active", nil)
	require.Equal(t, http.StatusOK, rec.Code)
	canvasID := dataOf(t, body)["canvas"].(map[string]any)["id"].(string)
	rec, _ = h.do(alice, http.MethodPost, "/api/images/canvases/"+canvasID+"/items", map[string]any{"image_refs": []string{id, third}})
	require.Equal(t, http.StatusOK, rec.Code, rec.Body.String())
	entriesBefore := countFiles(t, filepath.Join(h.dir, strconv.Itoa(alice)))
	rec, body = h.do(alice, http.MethodPost, "/api/images/delete", map[string]any{"ids": []string{third, bobsID, third}})
	require.Equal(t, http.StatusOK, rec.Code, rec.Body.String())
	assert.Equal(t, []any{third}, dataOf(t, body)["deleted_ids"])
	assert.Equal(t, entriesBefore-2, countFiles(t, filepath.Join(h.dir, strconv.Itoa(alice))), "file and thumbnail were removed")
	rec, body = h.do(alice, http.MethodGet, "/api/images/"+third, nil)
	assertImageError(t, rec, body, http.StatusNotFound, "IMAGE_NOT_FOUND")
	rec, body = h.do(bob, http.MethodGet, "/api/images/"+bobsID, nil)
	require.Equal(t, http.StatusOK, rec.Code, "bob's image survived alice's delete call")
	rec, body = h.do(alice, http.MethodGet, "/api/images/canvases/"+canvasID, nil)
	assert.Len(t, dataOf(t, body)["canvas"].(map[string]any)["items"], 1, "the deleted image left the canvas")
	rec, body = h.do(alice, http.MethodGet, "/api/images/links?refs=tpl_5", nil)
	assert.Empty(t, dataOf(t, body)["links"])
	oversized := make([]string, model.ImageDeleteMax+1)
	for i := range oversized {
		oversized[i] = "img_" + strings.Repeat("a", 19) + strconv.Itoa(i%10)
	}
	rec, body = h.do(alice, http.MethodPost, "/api/images/delete", map[string]any{"ids": oversized})
	assertImageError(t, rec, body, http.StatusUnprocessableEntity, "IMAGE_INVALID")
	rec, body = h.do(alice, http.MethodPost, "/api/images/delete", map[string]any{"ids": []string{"../etc"}})
	assertImageError(t, rec, body, http.StatusUnprocessableEntity, "IMAGE_INVALID")

	// The per-user image limit is enforced before anything is left in storage.
	operation_setting.GetImageStudioSetting().MaxImagesPerUser = 2
	filesBefore := countFiles(t, filepath.Join(h.dir, strconv.Itoa(alice)))
	rec, body = h.upload(alice, "d.png", samplePNG(t, 21, 21, 70))
	assertImageError(t, rec, body, http.StatusUnprocessableEntity, "IMAGE_LIMIT")
	assert.Equal(t, filesBefore, countFiles(t, filepath.Join(h.dir, strconv.Itoa(alice))))
	rec, _ = h.upload(alice, "a-again.png", pngBytes)
	assert.Equal(t, http.StatusOK, rec.Code, "a duplicate upload is not a new image, so the limit does not apply")
}

func countFiles(t *testing.T, dir string) int {
	t.Helper()
	n := 0
	require.NoError(t, filepath.WalkDir(dir, func(_ string, d os.DirEntry, err error) error {
		if err == nil && !d.IsDir() {
			n++
		}
		return nil
	}))
	return n
}

func TestImageStudioCanvasAPI(t *testing.T) {
	h := newImageStudioHarness(t)
	const alice, bob = 11, 12

	upload := func(user int, shade uint8) string {
		_, body := h.upload(user, "x.png", samplePNG(t, 16, 16, shade))
		return dataOf(t, body)["public_id"].(string)
	}
	canvasOf := func(body map[string]any) map[string]any { return dataOf(t, body)["canvas"].(map[string]any) }
	a, b := upload(alice, 1), upload(alice, 2)
	foreign := upload(bob, 3)

	rec, body := h.do(alice, http.MethodGet, "/api/images/canvases/active", nil)
	require.Equal(t, http.StatusOK, rec.Code)
	active := canvasOf(body)
	first := active["id"].(string)
	assert.Regexp(t, `^cnv_[a-z0-9]{20}$`, first)
	assert.Nil(t, active["name"])
	assert.EqualValues(t, 0, active["item_count"])
	assert.Equal(t, []any{}, active["items"])

	// Clear canvas on an empty canvas reuses it (200), a stale id conflicts (409 + current).
	rec, body = h.do(alice, http.MethodPost, "/api/images/canvases", map[string]any{"previous_canvas_id": first})
	require.Equal(t, http.StatusOK, rec.Code)
	assert.Equal(t, true, dataOf(t, body)["reused"])
	rec, body = h.do(alice, http.MethodPost, "/api/images/canvases", map[string]any{"previous_canvas_id": "cnv_" + strings.Repeat("z", 20)})
	assertImageError(t, rec, body, http.StatusConflict, "IMAGE_CONFLICT")
	assert.Equal(t, first, body["current"].(map[string]any)["id"])
	rec, body = h.do(alice, http.MethodPost, "/api/images/canvases", map[string]any{"previous_canvas_id": "nope"})
	assertImageError(t, rec, body, http.StatusUnprocessableEntity, "IMAGE_INVALID")
	rec, body = h.do(alice, http.MethodPost, "/api/images/canvases", []byte("{broken"), "Content-Type", "application/json")
	assertImageError(t, rec, body, http.StatusUnprocessableEntity, "IMAGE_INVALID")

	// Members.
	rec, body = h.do(alice, http.MethodPost, "/api/images/canvases/"+first+"/items", map[string]any{"image_refs": []string{a, b, a}})
	require.Equal(t, http.StatusOK, rec.Code, rec.Body.String())
	assert.Len(t, dataOf(t, body)["items"], 2)
	rec, body = h.do(alice, http.MethodPost, "/api/images/canvases/"+first+"/items", map[string]any{"image_refs": []string{foreign}})
	assertImageError(t, rec, body, http.StatusUnprocessableEntity, "IMAGE_INVALID")
	assert.Equal(t, "unknown", body["reason"])
	rec, body = h.do(alice, http.MethodPost, "/api/images/canvases/"+first+"/items", map[string]any{"image_refs": []string{}})
	assertImageError(t, rec, body, http.StatusUnprocessableEntity, "IMAGE_INVALID")
	rec, body = h.do(bob, http.MethodGet, "/api/images/canvases/"+first, nil)
	assertImageError(t, rec, body, http.StatusNotFound, "IMAGE_NOT_FOUND")
	for _, hostile := range []string{"cnv_../x", "CNV_" + strings.ToUpper(first[4:]), "active%00", "1"} {
		rec, _ = h.do(alice, http.MethodGet, "/api/images/canvases/"+hostile, nil)
		assert.Equal(t, http.StatusNotFound, rec.Code, hostile)
	}
	rec, body = h.do(bob, http.MethodPost, "/api/images/canvases/"+first+"/items", map[string]any{"image_refs": []string{foreign}})
	assertImageError(t, rec, body, http.StatusNotFound, "IMAGE_NOT_FOUND")

	// Positions: integers within the range; null pairs mean automatic layout.
	positions := func(entries ...map[string]any) (*httptest.ResponseRecorder, map[string]any) {
		return h.do(alice, http.MethodPut, "/api/images/canvases/"+first+"/positions", map[string]any{"positions": entries})
	}
	rec, _ = positions(map[string]any{"image_ref": a, "x": 100000, "y": -100000}, map[string]any{"image_ref": b, "x": nil, "y": nil})
	require.Equal(t, http.StatusOK, rec.Code, rec.Body.String())
	for _, bad := range []map[string]any{
		{"image_ref": a, "x": 100001, "y": 0}, {"image_ref": a, "x": 1.5, "y": 0}, {"image_ref": a, "x": 1, "y": nil}, {"image_ref": "x", "x": 1, "y": 1},
	} {
		rec, body = positions(bad)
		assertImageError(t, rec, body, http.StatusUnprocessableEntity, "IMAGE_INVALID")
	}
	rec, body = h.do(alice, http.MethodGet, "/api/images/canvases/"+first, nil)
	items := canvasOf(body)["items"].([]any)
	assert.EqualValues(t, 100000, items[0].(map[string]any)["x"])
	assert.EqualValues(t, -100000, items[0].(map[string]any)["y"])
	assert.Nil(t, items[1].(map[string]any)["x"])

	// Rename: null clears, errors carry a reason, a stale version conflicts with the current summary.
	rename := func(name any, version int) (*httptest.ResponseRecorder, map[string]any) {
		return h.do(alice, http.MethodPatch, "/api/images/canvases/"+first, map[string]any{"name": name, "version": version})
	}
	rec, body = rename("  Dusk  ", 1)
	require.Equal(t, http.StatusOK, rec.Code, rec.Body.String())
	assert.Equal(t, "Dusk", canvasOf(body)["name"])
	assert.EqualValues(t, 2, canvasOf(body)["version"])
	rec, body = rename("Again", 1)
	assertImageError(t, rec, body, http.StatusConflict, "IMAGE_CONFLICT")
	assert.EqualValues(t, 2, body["current"].(map[string]any)["version"])
	rec, body = rename(strings.Repeat("x", 61), 2)
	assertImageError(t, rec, body, http.StatusUnprocessableEntity, "IMAGE_INVALID")
	assert.Equal(t, "too_long", body["reason"])
	rec, body = rename("bad‮name", 2)
	assert.Equal(t, "invalid_chars", body["reason"])
	rec, body = rename(strings.Repeat("😀", 60), 2)
	assert.Equal(t, http.StatusOK, rec.Code, "60 emoji are 60 characters")
	rec, body = rename(nil, 3)
	require.Equal(t, http.StatusOK, rec.Code)
	assert.Nil(t, canvasOf(body)["name"])
	rec, body = h.do(alice, http.MethodPatch, "/api/images/canvases/"+first, map[string]any{"version": 4})
	assertImageError(t, rec, body, http.StatusUnprocessableEntity, "IMAGE_INVALID")
	rec, body = h.do(alice, http.MethodPatch, "/api/images/canvases/"+first, map[string]any{"name": 5, "version": 4})
	assertImageError(t, rec, body, http.StatusUnprocessableEntity, "IMAGE_INVALID")

	// A real Clear creates the second canvas; the first goes to the history.
	rec, body = h.do(alice, http.MethodPost, "/api/images/canvases", map[string]any{"previous_canvas_id": first})
	require.Equal(t, http.StatusCreated, rec.Code)
	assert.Equal(t, false, dataOf(t, body)["reused"])
	second := canvasOf(body)["id"].(string)
	rec, body = h.do(alice, http.MethodGet, "/api/images/canvases?limit=1", nil)
	require.Equal(t, http.StatusOK, rec.Code)
	data := dataOf(t, body)
	assert.Equal(t, second, data["active_canvas_id"])
	assert.EqualValues(t, 2, data["total"])
	cursor, _ := data["next_cursor"].(string)
	require.NotEmpty(t, cursor)
	rec, body = h.do(alice, http.MethodGet, "/api/images/canvases?limit=1&cursor="+cursor, nil)
	require.Equal(t, http.StatusOK, rec.Code)
	assert.Equal(t, first, dataOf(t, body)["items"].([]any)[0].(map[string]any)["id"])
	assert.Equal(t, b, dataOf(t, body)["items"].([]any)[0].(map[string]any)["cover_image_ref"])
	for _, query := range []string{"limit=0", "limit=51", "cursor=%24", "limit=abc"} {
		rec, body = h.do(alice, http.MethodGet, "/api/images/canvases?"+query, nil)
		assertImageError(t, rec, body, http.StatusUnprocessableEntity, "IMAGE_INVALID")
	}

	// Open / delete / remove member.
	rec, body = h.do(alice, http.MethodPost, "/api/images/canvases/"+first+"/activate", nil)
	require.Equal(t, http.StatusOK, rec.Code)
	assert.Equal(t, first, canvasOf(body)["id"])
	rec, _ = h.do(alice, http.MethodDelete, "/api/images/canvases/"+first+"/items/"+a, nil)
	assert.Equal(t, http.StatusOK, rec.Code)
	rec, _ = h.do(alice, http.MethodDelete, "/api/images/canvases/"+first+"/items/"+a, nil)
	assert.Equal(t, http.StatusOK, rec.Code, "removing a missing member succeeds")
	rec, body = h.do(alice, http.MethodDelete, "/api/images/canvases/"+first, nil)
	require.Equal(t, http.StatusOK, rec.Code)
	assert.NotEqual(t, first, dataOf(t, body)["active_canvas_id"])
	rec, body = h.do(alice, http.MethodGet, "/api/images/"+b, nil)
	assert.Equal(t, http.StatusOK, rec.Code, "deleting a canvas never deletes its images")
	rec, body = h.do(alice, http.MethodDelete, "/api/images/canvases/"+first, nil)
	assertImageError(t, rec, body, http.StatusNotFound, "IMAGE_NOT_FOUND")
}

func TestImageFileRoutesAreNotGzipped(t *testing.T) {
	assert.Regexp(t, imageFileGzipExclusion, "/api/images/img_abcdefghij0123456789/file")
	assert.Regexp(t, imageFileGzipExclusion, "/api/images/img_abcdefghij0123456789/thumb")
	assert.Regexp(t, imageFileGzipExclusion, "/api/images/img_abcdefghij0123456789/file?download=1")
	assert.NotRegexp(t, imageFileGzipExclusion, "/api/images/img_abcdefghij0123456789")
	assert.NotRegexp(t, imageFileGzipExclusion, "/api/images")
	assert.NotRegexp(t, imageFileGzipExclusion, "/api/images/canvases/cnv_abcdefghij0123456789")
}

func TestImageFileRoutesSkipThePerIPLimiter(t *testing.T) {
	gin.SetMode(gin.TestMode)
	engine := gin.New()
	engine.Use(exemptImageFiles(func(c *gin.Context) { c.AbortWithStatus(http.StatusTooManyRequests) }))
	engine.NoRoute(func(c *gin.Context) { c.Status(http.StatusOK) })
	status := func(path string) int {
		rec := httptest.NewRecorder()
		engine.ServeHTTP(rec, httptest.NewRequest(http.MethodGet, path, nil))
		return rec.Code
	}
	assert.Equal(t, http.StatusOK, status("/api/images/img_abcdefghij0123456789/thumb"))
	assert.Equal(t, http.StatusOK, status("/api/images/img_abcdefghij0123456789/file"))
	assert.Equal(t, http.StatusTooManyRequests, status("/api/images"), "other routes keep the per-IP limit")
	assert.Equal(t, http.StatusTooManyRequests, status("/api/images/img_abcdefghij0123456789"))
}

func TestImageStudioConfigRouteFollowsImagesModule(t *testing.T) {
	engine := newAccessTokenScopeTestEngine(t)
	previousOptions := common.OptionMap
	previousSetting := *operation_setting.GetImageStudioSetting()
	t.Cleanup(func() {
		common.OptionMapRWMutex.Lock()
		common.OptionMap = previousOptions
		common.OptionMapRWMutex.Unlock()
		*operation_setting.GetImageStudioSetting() = previousSetting
	})
	setModule := func(raw string) {
		common.OptionMapRWMutex.Lock()
		common.OptionMap = map[string]string{"HeaderNavModules": raw}
		common.OptionMapRWMutex.Unlock()
	}
	get := func() *httptest.ResponseRecorder {
		recorder := httptest.NewRecorder()
		engine.ServeHTTP(recorder, httptest.NewRequest(http.MethodGet, "/api/images/config", nil))
		return recorder
	}

	// The module is off until an admin turns it on, so the route is closed.
	setModule("")
	assert.Equal(t, http.StatusForbidden, get().Code)
	setModule(`{"images":{"enabled":false,"requireAuth":false}}`)
	assert.Equal(t, http.StatusForbidden, get().Code)

	// Open to signed-out visitors once enabled, without storage settings.
	operation_setting.GetImageStudioSetting().S3Bucket = "private-bucket"
	operation_setting.GetImageStudioSetting().ShowcaseHosts = []string{"cdn.example.com"}
	setModule(`{"images":{"enabled":true,"requireAuth":false}}`)
	recorder := get()
	require.Equal(t, http.StatusOK, recorder.Code)
	assert.Contains(t, recorder.Header().Get("Cache-Control"), "no-store")
	var body struct {
		Success bool           `json:"success"`
		Data    map[string]any `json:"data"`
	}
	require.NoError(t, common.Unmarshal(recorder.Body.Bytes(), &body))
	assert.True(t, body.Success)
	assert.Equal(t, []any{"cdn.example.com"}, body.Data["showcase_hosts"])
	for _, key := range []string{"enabled", "models", "max_prompt_chars", "max_upload_bytes", "max_images_per_user", "max_running_jobs_per_user", "jobs_per_minute_per_user", "job_timeout_seconds"} {
		assert.Contains(t, body.Data, key)
	}
	for _, key := range []string{"storage_driver", "local_dir", "s3_bucket", "s3_secret", "s3_access_key_id", "s3_endpoint"} {
		assert.NotContains(t, body.Data, key)
	}
	assert.NotContains(t, recorder.Body.String(), "private-bucket")

	// When the module needs a session, an anonymous visitor is turned away.
	setModule(`{"images":{"enabled":true,"requireAuth":true}}`)
	assert.Equal(t, http.StatusUnauthorized, get().Code)
}
