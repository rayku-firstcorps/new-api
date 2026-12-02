package operation_setting

import (
	"net/url"
	"regexp"
	"slices"
	"strconv"
	"strings"
	"unicode/utf8"

	"github.com/QuantumNous/new-api/common"
	"github.com/QuantumNous/new-api/setting/config"
)

const (
	ImageStudioOptionPrefix      = "image_studio_setting."
	ImageStudioS3SecretOptionKey = "image_studio_setting.s3_secret"
	ImageStudioGroupOptionKey    = "image_studio_setting.group"
	ImageStudioStorageLocal      = "local"
	ImageStudioStorageS3         = "s3"
	ImageStudioDefaultLocalDir   = "image-studio"
	ImageStudioMaxModels         = 50
	ImageStudioMaxShowcaseHosts  = 50
	ImageStudioMaxModelSizes     = 30

	imageStudioMaxLocalDirLength   = 512
	imageStudioMaxS3FieldLength    = 512
	imageStudioMaxUploadBytesLimit = 64 << 20
)

// ImageStudioQualities is the allowlist of image quality tiers.
var ImageStudioQualities = []string{"auto", "low", "medium", "high", "standard", "hd"}

var (
	imageStudioSizePattern   = regexp.MustCompile(`^[0-9]{2,4}x[0-9]{2,4}$`)
	imageStudioHostLabel     = regexp.MustCompile(`^[a-z0-9]([a-z0-9-]{0,61}[a-z0-9])?$`)
	imageStudioS3PrefixRegex = regexp.MustCompile(`^[A-Za-z0-9._/-]*$`)
	imageStudioRegionRegex   = regexp.MustCompile(`^[A-Za-z0-9-]{1,64}$`)
	imageStudioBucketRegex   = regexp.MustCompile(`^[a-z0-9][a-z0-9.-]{1,61}[a-z0-9]$`)
)

// ImageStudioModel is one model offered by the image studio.
type ImageStudioModel struct {
	Model        string   `json:"model"`
	Sizes        []string `json:"sizes"`
	Qualities    []string `json:"qualities"`
	MaxN         int      `json:"max_n"`
	SupportsEdit bool     `json:"supports_edit"`
}

// ImageStudioSetting configures the image studio: offered models, limits and
// where image files are stored.
type ImageStudioSetting struct {
	Models                []ImageStudioModel `json:"models"`
	MaxPromptChars        int                `json:"max_prompt_chars"`
	MaxUploadBytes        int64              `json:"max_upload_bytes"`
	MaxImagesPerUser      int                `json:"max_images_per_user"`
	MaxRunningJobsPerUser int                `json:"max_running_jobs_per_user"`
	JobsPerMinutePerUser  int                `json:"jobs_per_minute_per_user"`
	JobTimeoutSeconds     int                `json:"job_timeout_seconds"`
	ShowcaseHosts         []string           `json:"showcase_hosts"`
	// Group is the one group every image job runs in (its channels and its
	// price ratio), whatever group the user belongs to. Empty means image
	// generation is not configured and new jobs are refused.
	Group string `json:"group"`

	StorageDriver string `json:"storage_driver"`
	// LocalDir is relative to the working directory unless absolute. With
	// several nodes, local storage needs a shared volume (or use s3).
	LocalDir      string `json:"local_dir"`
	S3Endpoint    string `json:"s3_endpoint"`
	S3Region      string `json:"s3_region"`
	S3Bucket      string `json:"s3_bucket"`
	S3Prefix      string `json:"s3_prefix"`
	S3AccessKeyID string `json:"s3_access_key_id"`
	// S3Secret is write-only. Its key ends in "secret", so GET /api/option
	// filters it out; an empty save means "keep the current value".
	S3Secret         string `json:"s3_secret"`
	S3ForcePathStyle bool   `json:"s3_force_path_style"`
}

var imageStudioSetting = ImageStudioSetting{
	Models:                []ImageStudioModel{},
	MaxPromptChars:        32000,
	MaxUploadBytes:        10 << 20,
	MaxImagesPerUser:      5000,
	MaxRunningJobsPerUser: 2,
	JobsPerMinutePerUser:  6,
	JobTimeoutSeconds:     300,
	ShowcaseHosts:         []string{},
	StorageDriver:         ImageStudioStorageLocal,
	LocalDir:              ImageStudioDefaultLocalDir,
}

func init() {
	config.GlobalConfig.Register("image_studio_setting", &imageStudioSetting)
}

func GetImageStudioSetting() *ImageStudioSetting {
	return &imageStudioSetting
}

// IsImageStudioOption reports whether key belongs to the image studio setting.
func IsImageStudioOption(key string) bool {
	return strings.HasPrefix(key, ImageStudioOptionPrefix)
}

func imageStudioInvalid(field string) error {
	return common.NewMessage("Invalid image studio setting: {{field}}", map[string]any{"field": field})
}

// ValidateImageStudioModels checks the offered model list.
func ValidateImageStudioModels(models []ImageStudioModel) error {
	if len(models) > ImageStudioMaxModels {
		return imageStudioInvalid("models")
	}
	seen := make(map[string]struct{}, len(models))
	for _, entry := range models {
		name := strings.TrimSpace(entry.Model)
		if name == "" || name != entry.Model || utf8.RuneCountInString(name) > 128 {
			return imageStudioInvalid("model")
		}
		if _, dup := seen[name]; dup {
			return imageStudioInvalid("model")
		}
		seen[name] = struct{}{}
		if len(entry.Sizes) == 0 || len(entry.Sizes) > ImageStudioMaxModelSizes {
			return imageStudioInvalid("sizes")
		}
		for _, size := range entry.Sizes {
			if size != "auto" && !imageStudioSizePattern.MatchString(size) {
				return imageStudioInvalid("sizes")
			}
		}
		if len(entry.Qualities) == 0 || len(entry.Qualities) > len(ImageStudioQualities) {
			return imageStudioInvalid("qualities")
		}
		for _, quality := range entry.Qualities {
			if !slices.Contains(ImageStudioQualities, quality) {
				return imageStudioInvalid("qualities")
			}
		}
		if entry.MaxN < 1 || entry.MaxN > 4 {
			return imageStudioInvalid("max_n")
		}
	}
	return nil
}

// ValidateImageStudioShowcaseHosts accepts bare lower-case host names only:
// no scheme, port, path or wildcard.
func ValidateImageStudioShowcaseHosts(hosts []string) error {
	if len(hosts) > ImageStudioMaxShowcaseHosts {
		return imageStudioInvalid("showcase_hosts")
	}
	for _, host := range hosts {
		if !isBareHostname(host) {
			return imageStudioInvalid("showcase_hosts")
		}
	}
	return nil
}

func isBareHostname(host string) bool {
	if host == "" || len(host) > 253 {
		return false
	}
	labels := strings.Split(host, ".")
	if len(labels) < 2 {
		return false
	}
	for _, label := range labels {
		if !imageStudioHostLabel.MatchString(label) {
			return false
		}
	}
	return true
}

func validateImageStudioIntRange(value string, minValue, maxValue int64, field string) error {
	number, err := strconv.ParseInt(value, 10, 64)
	if err != nil || number < minValue || number > maxValue {
		return imageStudioInvalid(field)
	}
	return nil
}

func validateImageStudioS3Endpoint(value string) error {
	if value == "" {
		return nil
	}
	parsed, err := url.Parse(value)
	if err != nil || len(value) > imageStudioMaxS3FieldLength ||
		(parsed.Scheme != "https" && parsed.Scheme != "http") || parsed.Host == "" ||
		parsed.User != nil || parsed.RawQuery != "" || parsed.Fragment != "" ||
		(parsed.Path != "" && parsed.Path != "/") {
		return imageStudioInvalid("s3_endpoint")
	}
	return nil
}

// ValidateImageStudioOption validates one image_studio_setting.* option value.
// Keys outside the setting are ignored.
func ValidateImageStudioOption(key, value string) error {
	if !IsImageStudioOption(key) {
		return nil
	}
	field := strings.TrimPrefix(key, ImageStudioOptionPrefix)
	switch field {
	case "models":
		var models []ImageStudioModel
		if err := common.UnmarshalJsonStr(value, &models); err != nil {
			return imageStudioInvalid(field)
		}
		return ValidateImageStudioModels(models)
	case "showcase_hosts":
		var hosts []string
		if err := common.UnmarshalJsonStr(value, &hosts); err != nil {
			return imageStudioInvalid(field)
		}
		return ValidateImageStudioShowcaseHosts(hosts)
	case "max_prompt_chars":
		return validateImageStudioIntRange(value, 1, 100000, field)
	case "max_upload_bytes":
		return validateImageStudioIntRange(value, 1<<10, imageStudioMaxUploadBytesLimit, field)
	case "max_images_per_user":
		return validateImageStudioIntRange(value, 1, 1000000, field)
	case "max_running_jobs_per_user":
		return validateImageStudioIntRange(value, 1, 20, field)
	case "jobs_per_minute_per_user":
		return validateImageStudioIntRange(value, 1, 600, field)
	case "job_timeout_seconds":
		return validateImageStudioIntRange(value, 30, 1800, field)
	case "group":
		// That the group exists is checked where the group list is reachable
		// (model.validateOptionValue); this package cannot import ratio_setting.
		if value == "auto" || value != strings.TrimSpace(value) || utf8.RuneCountInString(value) > 64 || strings.ContainsAny(value, "\r\n\x00") {
			return imageStudioInvalid(field)
		}
	case "storage_driver":
		if value != ImageStudioStorageLocal && value != ImageStudioStorageS3 {
			return imageStudioInvalid(field)
		}
	case "local_dir":
		if strings.TrimSpace(value) == "" || len(value) > imageStudioMaxLocalDirLength || strings.ContainsRune(value, 0) {
			return imageStudioInvalid(field)
		}
	case "s3_endpoint":
		return validateImageStudioS3Endpoint(value)
	case "s3_region":
		if value != "" && !imageStudioRegionRegex.MatchString(value) {
			return imageStudioInvalid(field)
		}
	case "s3_bucket":
		if value != "" && !imageStudioBucketRegex.MatchString(value) {
			return imageStudioInvalid(field)
		}
	case "s3_prefix":
		if len(value) > 200 || !imageStudioS3PrefixRegex.MatchString(value) || strings.Contains(value, "..") {
			return imageStudioInvalid(field)
		}
	case "s3_access_key_id", "s3_secret":
		if len(value) > imageStudioMaxS3FieldLength || strings.ContainsAny(value, "\r\n\x00") {
			return imageStudioInvalid(field)
		}
	case "s3_force_path_style":
		if value != "true" && value != "false" {
			return imageStudioInvalid(field)
		}
	}
	return nil
}
