package operation_setting

import (
	"strings"
	"testing"

	"github.com/QuantumNous/new-api/common"
	"github.com/stretchr/testify/assert"
	"github.com/stretchr/testify/require"
)

func TestValidateImageStudioOption(t *testing.T) {
	model := func(mutate func(*ImageStudioModel)) string {
		entry := ImageStudioModel{Model: "gpt-image-1", Sizes: []string{"1024x1024", "auto"}, Qualities: []string{"auto", "high"}, MaxN: 4, SupportsEdit: true}
		mutate(&entry)
		encoded, err := common.Marshal([]ImageStudioModel{entry})
		require.NoError(t, err)
		return string(encoded)
	}
	hosts := func(values ...string) string {
		encoded, err := common.Marshal(values)
		require.NoError(t, err)
		return string(encoded)
	}
	tests := []struct {
		name  string
		key   string
		value string
		ok    bool
	}{
		{"valid model", "models", model(func(*ImageStudioModel) {}), true},
		{"empty list", "models", "[]", true},
		{"max_n lower bound", "models", model(func(m *ImageStudioModel) { m.MaxN = 1 }), true},
		{"max_n zero", "models", model(func(m *ImageStudioModel) { m.MaxN = 0 }), false},
		{"max_n five", "models", model(func(m *ImageStudioModel) { m.MaxN = 5 }), false},
		{"size with spaces", "models", model(func(m *ImageStudioModel) { m.Sizes = []string{"1024 x 1024"} }), false},
		{"size too long", "models", model(func(m *ImageStudioModel) { m.Sizes = []string{"10240x1024"} }), false},
		{"size one digit", "models", model(func(m *ImageStudioModel) { m.Sizes = []string{"1x1"} }), false},
		{"no sizes", "models", model(func(m *ImageStudioModel) { m.Sizes = nil }), false},
		{"unknown quality", "models", model(func(m *ImageStudioModel) { m.Qualities = []string{"ultra"} }), false},
		{"hd quality", "models", model(func(m *ImageStudioModel) { m.Qualities = []string{"standard", "hd"} }), true},
		{"blank model", "models", model(func(m *ImageStudioModel) { m.Model = "  " }), false},
		{"not json", "models", "gpt-image-1", false},
		{"host ok", "showcase_hosts", hosts("cdn.example.com", "img-1.example.org"), true},
		{"host with scheme", "showcase_hosts", hosts("https://cdn.example.com"), false},
		{"host with path", "showcase_hosts", hosts("cdn.example.com/a"), false},
		{"host with port", "showcase_hosts", hosts("cdn.example.com:8443"), false},
		{"host wildcard", "showcase_hosts", hosts("*.example.com"), false},
		{"host single label", "showcase_hosts", hosts("localhost"), false},
		{"host upper case", "showcase_hosts", hosts("CDN.example.com"), false},
		{"host userinfo", "showcase_hosts", hosts("a@cdn.example.com"), false},
		{"timeout low", "job_timeout_seconds", "29", false},
		{"timeout ok", "job_timeout_seconds", "300", true},
		{"upload zero", "max_upload_bytes", "0", false},
		{"upload 10MB", "max_upload_bytes", "10485760", true},
		{"jobs per minute text", "jobs_per_minute_per_user", "many", false},
		{"driver s3", "storage_driver", "s3", true},
		{"driver other", "storage_driver", "ftp", false},
		{"local dir blank", "local_dir", " ", false},
		{"local dir ok", "local_dir", "image-studio", true},
		{"endpoint https", "s3_endpoint", "https://abc.r2.cloudflarestorage.com", true},
		{"endpoint with query", "s3_endpoint", "https://x.example.com/?a=b", false},
		{"endpoint with userinfo", "s3_endpoint", "https://user:pw@x.example.com", false},
		{"endpoint ftp", "s3_endpoint", "ftp://x.example.com", false},
		{"bucket ok", "s3_bucket", "my-bucket", true},
		{"bucket bad", "s3_bucket", "Bad_Bucket", false},
		{"prefix traversal", "s3_prefix", "a/../b", false},
		{"prefix ok", "s3_prefix", "studio/images", true},
		{"secret newline", "s3_secret", "a\nb", false},
		{"secret empty", "s3_secret", "", true},
		{"path style bad", "s3_force_path_style", "yes", false},
		{"group empty means not set", "group", "", true},
		{"group named", "group", "images-pool", true},
		{"group auto", "group", "auto", false},
		{"group too long", "group", strings.Repeat("g", 65), false},
		{"group padded", "group", " vip", false},
		{"group newline", "group", "vip\nx", false},
	}
	for _, tc := range tests {
		err := ValidateImageStudioOption(ImageStudioOptionPrefix+tc.key, tc.value)
		if tc.ok {
			assert.NoError(t, err, tc.name)
		} else {
			assert.Error(t, err, tc.name)
		}
	}
	assert.NoError(t, ValidateImageStudioOption("other.key", "anything"))
}

func TestImageStudioSettingDefaults(t *testing.T) {
	setting := GetImageStudioSetting()
	assert.Empty(t, setting.Models)
	assert.Equal(t, 32000, setting.MaxPromptChars)
	assert.Equal(t, int64(10<<20), setting.MaxUploadBytes)
	assert.Equal(t, 5000, setting.MaxImagesPerUser)
	assert.Equal(t, 2, setting.MaxRunningJobsPerUser)
	assert.Equal(t, 6, setting.JobsPerMinutePerUser)
	assert.Equal(t, 300, setting.JobTimeoutSeconds)
	assert.Equal(t, ImageStudioStorageLocal, setting.StorageDriver)
	assert.Equal(t, "image-studio", setting.LocalDir)
	assert.True(t, strings.HasSuffix(ImageStudioS3SecretOptionKey, "secret"), "must match the GET /api/option filter")
}
