package controller

import (
	"errors"
	"net/http"
	"strconv"
	"unicode/utf8"

	"github.com/QuantumNous/new-api/common"
	"github.com/QuantumNous/new-api/model"
	"github.com/QuantumNous/new-api/service"
	"github.com/QuantumNous/new-api/setting/operation_setting"
	"github.com/gin-gonic/gin"
)

// Image job API (/api/images/jobs). A job is a generation or edit request that
// runs in the background; the browser polls it. Everything is scoped to the
// session user, and another user's job and a missing one both answer 404. The
// prompt is returned only by GET /jobs/:id, to its owner.

const imageJobsModule = "images"

// ImageJobView is one job as the API returns it. The internal id, the group,
// the idempotency key, the request id and the node never appear.
type ImageJobView struct {
	PublicId      string   `json:"public_id"`
	Status        string   `json:"status"`
	FailureReason *string  `json:"failure_reason"`
	Kind          string   `json:"kind"`
	Model         string   `json:"model"`
	Size          string   `json:"size"`
	Quality       string   `json:"quality"`
	N             int      `json:"n"`
	SourceRef     *string  `json:"source_ref"`
	CanvasId      *string  `json:"canvas_id"`
	ResultRefs    []string `json:"result_refs"`
	// Quota is this request's consumed quota, nil when unknown (never shown as
	// 0). For a task-plugin model it is the charge at submission.
	Quota      *int    `json:"quota"`
	CreatedAt  int64   `json:"created_at"`
	StartedAt  *int64  `json:"started_at"`
	FinishedAt *int64  `json:"finished_at"`
	Prompt     *string `json:"prompt,omitempty"`
}

func newImageJobView(job model.ImageJob, canvasPublicIDs map[int]string, withPrompt bool) ImageJobView {
	view := ImageJobView{
		PublicId:   job.PublicId,
		Status:     job.Status,
		Kind:       job.Kind,
		Model:      job.Model,
		Size:       job.Size,
		Quality:    job.Quality,
		N:          job.N,
		ResultRefs: job.ResultRefList(),
		Quota:      job.Quota,
		CreatedAt:  job.CreatedAt,
	}
	if job.FailureReason != "" {
		view.FailureReason = &job.FailureReason
	}
	if job.SourceRef != "" {
		view.SourceRef = &job.SourceRef
	}
	if id, ok := canvasPublicIDs[job.CanvasId]; ok {
		view.CanvasId = &id
	}
	if job.StartedAt > 0 {
		view.StartedAt = &job.StartedAt
	}
	if job.FinishedAt > 0 {
		view.FinishedAt = &job.FinishedAt
	}
	if withPrompt {
		prompt := string(job.Prompt)
		view.Prompt = &prompt
	}
	return view
}

func imageJobViews(userID int, jobs []model.ImageJob, withPrompt bool) ([]ImageJobView, error) {
	ids := make([]int, 0, len(jobs))
	for _, job := range jobs {
		if job.CanvasId > 0 {
			ids = append(ids, job.CanvasId)
		}
	}
	canvases, err := model.GetImageCanvasPublicIDs(userID, ids)
	if err != nil {
		return nil, err
	}
	views := make([]ImageJobView, 0, len(jobs))
	for _, job := range jobs {
		views = append(views, newImageJobView(job, canvases, withPrompt))
	}
	return views, nil
}

// imageJobError maps a service or model error to the API contract. Unknown
// errors become a generic 500 that does not echo the cause.
func imageJobError(c *gin.Context, op string, err error) {
	var invalid *service.ImageJobInvalidError
	var rate *model.ImageJobRateError
	switch {
	case errors.As(err, &invalid):
		imageInvalid(c, invalid.Field)
	case errors.Is(err, service.ErrImageStudioStorage):
		imageAPIError(c, http.StatusServiceUnavailable, "IMAGE_STORAGE_UNAVAILABLE", "Image storage is unavailable")
	case errors.Is(err, service.ErrImageModelUnpriced):
		imageAPIError(c, http.StatusUnprocessableEntity, "IMAGE_MODEL_UNPRICED", "This model has no price set yet")
	case errors.Is(err, service.ErrImageGroupNotConfigured):
		imageAPIError(c, http.StatusUnprocessableEntity, "IMAGE_GROUP_NOT_CONFIGURED", "Image generation is not set up yet")
	case errors.Is(err, service.ErrImageSourceUnsupported):
		imageAPIError(c, http.StatusUnprocessableEntity, "IMAGE_SOURCE_UNSUPPORTED", "This image cannot be used as an edit source")
	case errors.Is(err, model.ErrImageNotFound), errors.Is(err, model.ErrImageCanvasNotFound), errors.Is(err, model.ErrImageJobNotFound):
		imageNotFound(c)
	case errors.Is(err, model.ErrImageJobIdempotency):
		imageInvalid(c, "idempotency_key")
	case errors.Is(err, model.ErrImageLimitReached):
		imageAPIError(c, http.StatusUnprocessableEntity, "IMAGE_LIMIT", "Image limit reached")
	case errors.As(err, &rate):
		c.Header("Retry-After", strconv.FormatInt(rate.RetryAfter, 10))
		imageAPIError(c, http.StatusTooManyRequests, "IMAGE_BUSY", "Too many image requests, try again shortly")
	case errors.Is(err, model.ErrImageJobAlreadyRunning):
		imageAPIError(c, http.StatusConflict, "IMAGE_ALREADY_RUNNING", "This request has already started and can no longer be canceled")
	case errors.Is(err, model.ErrImageJobFinished):
		imageAPIError(c, http.StatusConflict, "IMAGE_CONFLICT", "This request has already finished")
	default:
		imageInternalError(c, op, err)
	}
}

type imageJobRequestBody struct {
	IdempotencyKey string `json:"idempotency_key"`
	Prompt         string `json:"prompt"`
	Model          string `json:"model"`
	Size           string `json:"size"`
	Quality        string `json:"quality"`
	N              *int   `json:"n"`
	SourceRef      string `json:"source_ref"`
	CanvasId       string `json:"canvas_id"`
}

// ImageStudioCreateJob serves POST /api/images/jobs: 202 with the queued job
// (200 when the idempotency key was already used by an identical request).
func ImageStudioCreateJob(c *gin.Context) {
	if !common.GetHeaderNavAccess(imageJobsModule).Enabled {
		imageAPIError(c, http.StatusForbidden, "IMAGE_MODULE_DISABLED", "The image studio is not available")
		return
	}
	setting := operation_setting.GetImageStudioSetting()
	// A prompt may be up to max_prompt_chars code points of up to 4 bytes.
	limit := int64(setting.MaxPromptChars)*4 + 16<<10
	c.Request.Body = http.MaxBytesReader(c.Writer, c.Request.Body, limit)
	var body imageJobRequestBody
	if err := common.DecodeJsonBody(c.Request.Body, &body); err != nil {
		imageInvalid(c, "body")
		return
	}
	if utf8.RuneCountInString(body.Model) > 128 || len(body.Size) > 16 || len(body.Quality) > 16 {
		imageInvalid(c, "body")
		return
	}
	n := 1
	if body.N != nil {
		n = *body.N
	}
	if body.SourceRef != "" && !model.IsImageRef(body.SourceRef) {
		imageInvalid(c, "source_ref")
		return
	}
	req := service.ImageStudioJobRequest{
		UserID:         c.GetInt("id"),
		IdempotencyKey: body.IdempotencyKey,
		Prompt:         body.Prompt,
		Model:          body.Model,
		Size:           body.Size,
		Quality:        body.Quality,
		N:              n,
		SourceRef:      body.SourceRef,
		CanvasID:       body.CanvasId,
		ClientIP:       c.ClientIP(),
		AcceptLanguage: c.GetHeader("Accept-Language"),
	}
	job, created, err := service.CreateImageStudioJob(req)
	if err != nil {
		imageJobError(c, "create job", err)
		return
	}
	status := http.StatusOK
	if created {
		service.StartImageStudioJob(job, req)
		status = http.StatusAccepted
	}
	views, err := imageJobViews(req.UserID, []model.ImageJob{*job}, false)
	if err != nil {
		imageJobError(c, "create job", err)
		return
	}
	c.JSON(status, gin.H{"success": true, "message": "", "data": views[0]})
}

// ImageStudioListJobs serves GET /api/images/jobs?active=1: jobs in flight and
// those that finished in the last ten minutes, without prompts.
func ImageStudioListJobs(c *gin.Context) {
	if c.Query("active") != "1" {
		imageInvalid(c, "active")
		return
	}
	userID := c.GetInt("id")
	jobs, err := model.ListActiveImageJobs(userID)
	if err != nil {
		imageJobError(c, "list jobs", err)
		return
	}
	views, err := imageJobViews(userID, jobs, false)
	if err != nil {
		imageJobError(c, "list jobs", err)
		return
	}
	common.ApiSuccess(c, gin.H{"items": views})
}

// ImageStudioGetJob serves GET /api/images/jobs/:id, including the prompt (for
// "Edit prompt" and "Try again").
func ImageStudioGetJob(c *gin.Context) {
	userID := c.GetInt("id")
	job, err := model.GetImageJob(userID, c.Param("id"))
	if err != nil {
		imageJobError(c, "get job", err)
		return
	}
	views, err := imageJobViews(userID, []model.ImageJob{*job}, true)
	if err != nil {
		imageJobError(c, "get job", err)
		return
	}
	common.ApiSuccess(c, views[0])
}

// ImageStudioCancelJob serves POST /api/images/jobs/:id/cancel. Only a job that
// has not reached the upstream can be canceled; a running one answers 409
// IMAGE_ALREADY_RUNNING (the upstream call cannot be aborted, and aborting it
// would not guarantee that nothing is charged).
func ImageStudioCancelJob(c *gin.Context) {
	userID := c.GetInt("id")
	job, err := model.CancelQueuedImageJob(userID, c.Param("id"))
	if err != nil {
		imageJobError(c, "cancel job", err)
		return
	}
	views, err := imageJobViews(userID, []model.ImageJob{*job}, false)
	if err != nil {
		imageJobError(c, "cancel job", err)
		return
	}
	common.ApiSuccess(c, views[0])
}
