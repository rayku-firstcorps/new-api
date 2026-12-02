package router

import (
	"bytes"
	"context"
	"net"
	"net/http"
	"net/http/httptest"
	"sync"

	"github.com/QuantumNous/new-api/common"
	"github.com/QuantumNous/new-api/constant"
	"github.com/QuantumNous/new-api/middleware"
	"github.com/QuantumNous/new-api/model"
	"github.com/QuantumNous/new-api/relay/helper"
	"github.com/QuantumNous/new-api/service"

	"github.com/gin-gonic/gin"
)

// The image studio generates images for a session user in the background by
// calling the gateway's own image chain in process. The private engine below
// has the same handler chain as POST /v1/images/generations and /v1/images/edits
// (openAIImageProtocolHandlers), with TokenAuth replaced by
// middleware.ImageStudioInternalAuth. It never listens on a port: requests
// reach it only through runImageStudioRelay, whose context carries the caller.
// Channel selection, pre-consume, settlement, refund and the consume log are
// therefore the ordinary relay code; none of it is changed or bypassed.

func init() {
	service.SetImageStudioRelay(runImageStudioRelay)
	service.SetImageStudioPriceCheck(helper.ModelPriceConfigured)
}

var (
	imageStudioEngineOnce sync.Once
	imageStudioEngineInst *gin.Engine
)

// imageStudioCapture is filled by the engine for one request: the request id
// the RequestId middleware generated and the consume record of the relay.
type imageStudioCapture struct {
	requestID string
	quota     *int
}

type imageStudioCaptureKey struct{}

func newImageStudioEngine() *gin.Engine {
	engine := gin.New()
	engine.Use(middleware.PanicRecover(), middleware.RequestId(), middleware.I18n(), middleware.BodyStorageCleanup())
	engine.Use(captureImageStudioResult)
	for _, path := range []string{"/v1/images/generations", "/v1/images/edits"} {
		engine.POST(path, openAIImageProtocolHandlers(middleware.ImageStudioInternalAuth())...)
	}
	return engine
}

// captureImageStudioResult copies the request id and the consumed quota out of
// the gin context, which the caller cannot reach after ServeHTTP returns. The
// quota comes from the consume record the relay stores on the context, not from
// the log table: the log database may be separate or off. It is nil when the
// request produced no record (for a plugin-claimed model it is the
// submission-time charge).
func captureImageStudioResult(c *gin.Context) {
	capture, _ := c.Request.Context().Value(imageStudioCaptureKey{}).(*imageStudioCapture)
	if capture == nil {
		c.Next()
		return
	}
	capture.requestID = c.GetString(common.RequestIdKey)
	defer func() {
		if params, ok := common.GetContextKeyType[*model.RecordConsumeLogParams](c, constant.ContextKeyConsumeLog); ok && params != nil {
			quota := params.Quota
			capture.quota = &quota
		}
	}()
	c.Next()
}

// runImageStudioRelay serves one request on the private engine. The context is
// the caller's own (never the browser's), so a closed page cannot cancel it.
func runImageStudioRelay(ctx context.Context, req service.ImageStudioRelayRequest) service.ImageStudioRelayResponse {
	imageStudioEngineOnce.Do(func() { imageStudioEngineInst = newImageStudioEngine() })

	capture := &imageStudioCapture{}
	ctx = middleware.WithImageStudioCaller(ctx, middleware.ImageStudioCaller{UserID: req.UserID, Group: req.Group})
	ctx = context.WithValue(ctx, imageStudioCaptureKey{}, capture)

	request := httptest.NewRequest(http.MethodPost, req.Path, bytes.NewReader(req.Body)).WithContext(ctx)
	request.Header.Set("Content-Type", req.ContentType)
	if req.AcceptLanguage != "" {
		request.Header.Set("Accept-Language", req.AcceptLanguage)
	}
	// The consume log records the client IP only for users who enabled IP
	// logging; give it the submitter's address, not the test default.
	if ip := net.ParseIP(req.ClientIP); ip != nil {
		request.RemoteAddr = net.JoinHostPort(ip.String(), "0")
	}

	recorder := httptest.NewRecorder()
	imageStudioEngineInst.ServeHTTP(recorder, request)
	return service.ImageStudioRelayResponse{
		Status:    recorder.Code,
		Body:      recorder.Body.Bytes(),
		RequestID: capture.requestID,
		Quota:     capture.quota,
	}
}
