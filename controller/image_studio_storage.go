package controller

import (
	"net/http"

	"github.com/QuantumNous/new-api/common"
	"github.com/QuantumNous/new-api/service"
	"github.com/gin-gonic/gin"
)

// GetImageStudioStorageStatus reports what the settings page cannot read from
// GET /api/option: the active driver and whether the write-only S3 secret is set.
func GetImageStudioStorageStatus(c *gin.Context) {
	common.ApiSuccess(c, gin.H{
		"storage_driver":       service.ImageStudioStorageDriver(),
		"s3_secret_configured": service.ImageStudioS3SecretConfigured(),
	})
}

// TestImageStudioStorage writes, reads and deletes a probe object on the
// active driver. Failures return a reason code only: no credentials, no
// endpoint, no upstream text.
func TestImageStudioStorage(c *gin.Context) {
	reason := service.TestImageStorage(c.Request.Context())
	if reason != "" {
		common.ApiErrorStatus(c, http.StatusBadGateway,
			common.NewMessage("Image storage test failed"),
			gin.H{"code": "IMAGE_STORAGE_TEST_FAILED", "reason": reason})
		return
	}
	common.ApiSuccess(c, gin.H{"ok": true})
}

// GetImageStudioUnpricedModels lists the configured image models the relay
// would refuse for lack of a price (no ratio, price or billing expression,
// self-use mode off), computed with the same lookup the job preflight uses.
// /api/pricing cannot answer this: it shows a fallback ratio for them.
func GetImageStudioUnpricedModels(c *gin.Context) {
	common.ApiSuccess(c, gin.H{"models": service.UnpricedImageStudioModels()})
}
