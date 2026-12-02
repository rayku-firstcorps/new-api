package controller

import (
	"io/fs"
	"net/http"
	"net/http/httptest"
	"os"
	"path/filepath"
	"strings"
	"testing"

	"github.com/QuantumNous/new-api/common"
	"github.com/QuantumNous/new-api/model"
	"github.com/QuantumNous/new-api/setting/operation_setting"
	"github.com/gin-gonic/gin"
	"github.com/glebarez/sqlite"
	"github.com/stretchr/testify/assert"
	"github.com/stretchr/testify/require"
	"gorm.io/driver/mysql"
	"gorm.io/driver/postgres"
	"gorm.io/gorm"
)

const testS3Secret = "unit-test-s3-secret-value"

// openImageStudioTestDB uses SQLite unless TEST_MAINLAND_DB selects mysql or
// postgres (with TEST_MYSQL_DSN / TEST_POSTGRES_DSN), the same switch as the
// other option persistence tests.
func openImageStudioTestDB(t *testing.T) *gorm.DB {
	t.Helper()
	var driver gorm.Dialector = sqlite.Open(t.TempDir() + "/image-studio-options.db")
	switch os.Getenv("TEST_MAINLAND_DB") {
	case "mysql":
		driver = mysql.Open(os.Getenv("TEST_MYSQL_DSN"))
	case "postgres":
		driver = postgres.Open(os.Getenv("TEST_POSTGRES_DSN"))
	}
	db, err := gorm.Open(driver, &gorm.Config{})
	require.NoError(t, err)
	sqlDB, err := db.DB()
	require.NoError(t, err)
	previousDB, previousMap := model.DB, common.OptionMap
	previousSetting := *operation_setting.GetImageStudioSetting()
	model.DB = db
	common.OptionMap = map[string]string{}
	t.Cleanup(func() {
		model.DB, common.OptionMap = previousDB, previousMap
		*operation_setting.GetImageStudioSetting() = previousSetting
		_ = db.Session(&gorm.Session{AllowGlobalUpdate: true}).Delete(&model.Option{}).Error
		require.NoError(t, sqlDB.Close())
	})
	require.NoError(t, db.AutoMigrate(&model.Option{}, &model.UserImage{}))
	require.NoError(t, db.Session(&gorm.Session{AllowGlobalUpdate: true}).Delete(&model.Option{}).Error)
	return db
}

func getImageStudioOptions(t *testing.T) string {
	t.Helper()
	recorder := httptest.NewRecorder()
	c, _ := gin.CreateTestContext(recorder)
	c.Request = httptest.NewRequest(http.MethodGet, "/api/option/", nil)
	GetOptions(c)
	require.Equal(t, http.StatusOK, recorder.Code)
	return recorder.Body.String()
}

func TestImageStudioSettingOptions(t *testing.T) {
	db := openImageStudioTestDB(t)
	setting := operation_setting.GetImageStudioSetting()
	prefix := operation_setting.ImageStudioOptionPrefix

	models := `[{"model":"gpt-image-1","sizes":["1024x1024","auto"],"qualities":["auto","high"],"max_n":2,"supports_edit":true}]`
	require.NoError(t, model.UpdateOptionsBulk(map[string]string{
		prefix + "models":              models,
		prefix + "storage_driver":      "s3",
		prefix + "s3_endpoint":         "https://example.r2.cloudflarestorage.com",
		prefix + "s3_bucket":           "studio-bucket",
		prefix + "s3_access_key_id":    "AKIDEXAMPLE",
		prefix + "s3_secret":           testS3Secret,
		prefix + "s3_force_path_style": "true",
	}))
	require.Len(t, setting.Models, 1)
	assert.Equal(t, 2, setting.Models[0].MaxN)
	assert.Equal(t, testS3Secret, setting.S3Secret)

	// The secret reaches the database and the in-memory setting, never GET /api/option.
	var stored model.Option
	require.NoError(t, db.Where(&model.Option{Key: operation_setting.ImageStudioS3SecretOptionKey}).First(&stored).Error)
	assert.Equal(t, testS3Secret, stored.Value)
	body := getImageStudioOptions(t)
	assert.NotContains(t, body, testS3Secret)
	assert.NotContains(t, body, "s3_secret")
	assert.Contains(t, body, prefix+"s3_bucket")
	assert.Contains(t, body, prefix+"models")

	// An empty save means "keep the current secret", singly or in bulk.
	require.NoError(t, model.UpdateOption(operation_setting.ImageStudioS3SecretOptionKey, ""))
	require.NoError(t, model.UpdateOptionsBulk(map[string]string{
		operation_setting.ImageStudioS3SecretOptionKey: "",
		prefix + "s3_prefix":                           "studio",
	}))
	assert.Equal(t, testS3Secret, setting.S3Secret)
	assert.Equal(t, "studio", setting.S3Prefix)
	require.NoError(t, db.Where(&model.Option{Key: operation_setting.ImageStudioS3SecretOptionKey}).First(&stored).Error)
	assert.Equal(t, testS3Secret, stored.Value)

	// A new value replaces it.
	require.NoError(t, model.UpdateOption(operation_setting.ImageStudioS3SecretOptionKey, "rotated-secret-value"))
	assert.Equal(t, "rotated-secret-value", setting.S3Secret)

	// The group for Images is one of the system's groups; empty means not set.
	require.NoError(t, model.UpdateOption(prefix+"group", "vip"))
	assert.Equal(t, "vip", setting.Group)
	for _, bad := range []string{"no-such-group", "auto", strings.Repeat("g", 65)} {
		require.Error(t, model.UpdateOption(prefix+"group", bad), bad)
	}
	assert.Equal(t, "vip", setting.Group)
	require.NoError(t, model.UpdateOption(prefix+"group", ""))
	assert.Empty(t, setting.Group)

	// Invalid values are rejected before anything is stored or applied.
	invalid := map[string]string{
		prefix + "models":         `[{"model":"m","sizes":["10 x 10"],"qualities":["auto"],"max_n":1}]`,
		prefix + "storage_driver": "ftp",
		prefix + "s3_endpoint":    "https://user:pw@example.com",
	}
	for key, value := range invalid {
		require.Error(t, model.UpdateOption(key, value), key)
	}
	assert.Equal(t, "s3", setting.StorageDriver)
	assert.Equal(t, "https://example.r2.cloudflarestorage.com", setting.S3Endpoint)
	assert.Len(t, setting.Models, 1)
}

func TestImageStudioStorageEndpoints(t *testing.T) {
	setting := operation_setting.GetImageStudioSetting()
	previous := *setting
	t.Cleanup(func() { *setting = previous })
	setting.StorageDriver = operation_setting.ImageStudioStorageLocal
	setting.LocalDir = t.TempDir()
	setting.S3Secret = testS3Secret

	call := func(handler gin.HandlerFunc, method string) (int, string) {
		recorder := httptest.NewRecorder()
		c, _ := gin.CreateTestContext(recorder)
		c.Request = httptest.NewRequest(method, "/api/admin/images/storage", nil)
		handler(c)
		return recorder.Code, recorder.Body.String()
	}

	code, body := call(GetImageStudioStorageStatus, http.MethodGet)
	assert.Equal(t, http.StatusOK, code)
	assert.Contains(t, body, `"s3_secret_configured":true`)
	assert.Contains(t, body, `"storage_driver":"local"`)
	assert.NotContains(t, body, testS3Secret)

	code, body = call(TestImageStudioStorage, http.MethodPost)
	assert.Equal(t, http.StatusOK, code)
	assert.Contains(t, body, `"success":true`)
	leftovers := 0
	require.NoError(t, filepath.WalkDir(setting.LocalDir, func(_ string, entry fs.DirEntry, err error) error {
		if err == nil && !entry.IsDir() {
			leftovers++
		}
		return err
	}))
	assert.Zero(t, leftovers, "the probe object is removed")

	// An unconfigured S3 driver fails with a reason code and nothing else.
	setting.StorageDriver = operation_setting.ImageStudioStorageS3
	setting.S3Bucket = ""
	code, body = call(TestImageStudioStorage, http.MethodPost)
	assert.Equal(t, http.StatusBadGateway, code)
	assert.Contains(t, body, `"code":"IMAGE_STORAGE_TEST_FAILED"`)
	assert.Contains(t, body, `"reason":"not_configured"`)
	assert.False(t, strings.Contains(body, testS3Secret))
}

func TestAdminImageGenerationTemplateHandlersRejectUnsafeURLs(t *testing.T) {
	db := openImageStudioTestDB(t)
	require.NoError(t, db.AutoMigrate(&model.ImageGenerationTemplate{}))
	t.Cleanup(func() {
		_ = db.Session(&gorm.Session{AllowGlobalUpdate: true}).Delete(&model.ImageGenerationTemplate{}).Error
	})
	post := func(handler gin.HandlerFunc, body string) *httptest.ResponseRecorder {
		recorder := httptest.NewRecorder()
		c, _ := gin.CreateTestContext(recorder)
		c.Request = httptest.NewRequest(http.MethodPost, "/", strings.NewReader(body))
		c.Request.Header.Set("Content-Type", "application/json")
		handler(c)
		return recorder
	}

	recorder := post(AdminCreateImageGenerationTemplate, `{"title":"T","prompt":"p","image_url":"javascript:alert(1)","visible":true}`)
	require.Equal(t, http.StatusBadRequest, recorder.Code)
	assert.Contains(t, recorder.Body.String(), `"code":"IMAGE_TEMPLATE_INVALID"`)
	assert.Contains(t, recorder.Body.String(), `"message_key":"Invalid image template field: {{field}}"`)

	recorder = post(AdminCreateImageGenerationTemplate, `{"title":"T","prompt":"p","image_url":"/image-samples/a.webp","thumb_url":"/image-samples/a-thumb.webp","width":640,"height":480,"model":"m","visible":true}`)
	require.Equal(t, http.StatusOK, recorder.Code)
	assert.Contains(t, recorder.Body.String(), `"width":640`)

	// Import counts a row with an unsafe URL as failed and keeps the good one.
	recorder = post(AdminImportImageGenerationTemplates, `{"items":[
		{"title":"A","prompt":"p","image_url":"/a.webp","thumb_url":"/a-thumb.webp","width":10,"height":20,"model":"m"},
		{"title":"B","prompt":"p","image_url":"//evil.example.com/b.webp"}]}`)
	require.Equal(t, http.StatusOK, recorder.Code)
	assert.Contains(t, recorder.Body.String(), `"imported":1`)
	assert.Contains(t, recorder.Body.String(), `"failed":1`)
}
