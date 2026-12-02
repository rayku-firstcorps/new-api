package router

import (
	"regexp"

	"github.com/QuantumNous/new-api/controller"
	"github.com/QuantumNous/new-api/middleware"
	"github.com/gin-gonic/gin"
)

// imageFileGzipExclusion matches the owner-only image file routes, which carry
// already compressed images and are served without gzip.
const imageFileGzipExclusion = `^/api/images/img_[a-z0-9]{20}/(file|thumb)(\?.*)?$`

// imageStudioModule is the header-navigation module that switches the image studio on.
const imageStudioModule = "images"

var imageFileRoutePattern = regexp.MustCompile(imageFileGzipExclusion)

// exemptImageFiles skips a per-IP limiter for the owner-only image file and
// thumbnail routes. A gallery loads one thumbnail per card, which would use up
// the shared per-IP budget and starve the rest of the console; these routes
// have their own per-user limit (image-file) behind the session check.
func exemptImageFiles(limit gin.HandlerFunc) gin.HandlerFunc {
	return func(c *gin.Context) {
		if imageFileRoutePattern.MatchString(c.Request.URL.Path) {
			c.Next()
			return
		}
		limit(c)
	}
}

const (
	imageStudioWriteLimit    = 120
	imageStudioWriteWindow   = 60
	imageStudioFileReadLimit = 600
	imageStudioFileWindow    = 60
)

// registerImageStudioRoutes mounts the signed-in image studio API under
// /api/images: the library, links, canvases and generation jobs. Every route needs a session
// (UserAuth); writes are limited per user, uploads also per IP. Owner-only
// file routes are the one exception to "no-store": the files never change, so
// the browser may cache them privately. Routes that are public or admin-only
// are registered next to their own concern, not here.
func registerImageStudioRoutes(apiRouter *gin.RouterGroup, userAuth gin.HandlerFunc) {
	imagesRoute := apiRouter.Group("/images")

	fileRoute := imagesRoute.Group("", userAuth, middleware.UserRateLimit("image-file", imageStudioFileReadLimit, imageStudioFileWindow))
	{
		fileRoute.GET("/:id/file", controller.ImageStudioGetFile)
		fileRoute.GET("/:id/thumb", controller.ImageStudioGetThumb)
	}

	userRoute := imagesRoute.Group("", userAuth, middleware.DisableCache())
	write := middleware.UserRateLimit("image-write", imageStudioWriteLimit, imageStudioWriteWindow)
	// Routes that add stored data need the images module to be on; reading,
	// deleting and renaming stay open so a user can always clean up.
	moduleOn := middleware.HeaderNavModuleEnabled(imageStudioModule, "IMAGE_MODULE_DISABLED", "The image studio is not available")
	{
		userRoute.GET("", controller.ImageStudioListImages)
		userRoute.POST("/uploads", moduleOn, middleware.UploadRateLimit(), write, controller.ImageStudioUploadImage)
		userRoute.POST("/delete", write, controller.ImageStudioDeleteImages)

		jobRoute := userRoute.Group("/jobs")
		jobRoute.POST("", write, controller.ImageStudioCreateJob)
		jobRoute.GET("", controller.ImageStudioListJobs)
		jobRoute.GET("/:id", controller.ImageStudioGetJob)
		jobRoute.POST("/:id/cancel", write, controller.ImageStudioCancelJob)

		userRoute.GET("/links", controller.ImageStudioListLinks)
		userRoute.POST("/links", moduleOn, write, controller.ImageStudioCreateLink)
		userRoute.DELETE("/links", write, controller.ImageStudioDeleteLink)

		canvasRoute := userRoute.Group("/canvases")
		canvasRoute.GET("", controller.ImageStudioListCanvases)
		canvasRoute.GET("/active", controller.ImageStudioGetActiveCanvas)
		canvasRoute.POST("", moduleOn, write, controller.ImageStudioClearCanvas)
		canvasRoute.GET("/:id", controller.ImageStudioGetCanvas)
		canvasRoute.PATCH("/:id", write, controller.ImageStudioRenameCanvas)
		canvasRoute.DELETE("/:id", write, controller.ImageStudioDeleteCanvas)
		canvasRoute.POST("/:id/activate", write, controller.ImageStudioActivateCanvas)
		canvasRoute.POST("/:id/items", moduleOn, write, controller.ImageStudioAddCanvasItems)
		canvasRoute.DELETE("/:id/items/:ref", write, controller.ImageStudioRemoveCanvasItem)
		canvasRoute.PUT("/:id/positions", write, controller.ImageStudioSaveCanvasPositions)

		userRoute.GET("/:id", controller.ImageStudioGetImage)
		userRoute.PATCH("/:id", write, controller.ImageStudioUpdateImage)
	}
}
