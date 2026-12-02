package controller

import (
	"github.com/QuantumNous/new-api/common"
	"github.com/QuantumNous/new-api/setting/operation_setting"
	"github.com/gin-gonic/gin"
)

// GetImageStudioConfig returns the image studio settings a page needs, to
// signed-out visitors as well. The route sits behind the images navigation
// module, so a disabled module never reaches this handler. Storage settings
// (driver, directory, S3 fields) are not part of the response.
func GetImageStudioConfig(c *gin.Context) {
	setting := operation_setting.GetImageStudioSetting()
	models := setting.Models
	if models == nil {
		models = []operation_setting.ImageStudioModel{}
	}
	hosts := setting.ShowcaseHosts
	if hosts == nil {
		hosts = []string{}
	}
	common.ApiSuccess(c, gin.H{
		"enabled":                   true,
		"models":                    models,
		"max_prompt_chars":          setting.MaxPromptChars,
		"max_upload_bytes":          setting.MaxUploadBytes,
		"max_images_per_user":       setting.MaxImagesPerUser,
		"max_running_jobs_per_user": setting.MaxRunningJobsPerUser,
		"jobs_per_minute_per_user":  setting.JobsPerMinutePerUser,
		"job_timeout_seconds":       setting.JobTimeoutSeconds,
		"showcase_hosts":            hosts,
	})
}
