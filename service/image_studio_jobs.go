package service

import (
	"context"
	"errors"
	"fmt"
	"slices"
	"strings"
	"sync"
	"sync/atomic"
	"unicode/utf8"

	"github.com/QuantumNous/new-api/common"
	"github.com/QuantumNous/new-api/model"
	"github.com/QuantumNous/new-api/service/imagestore"
	"github.com/QuantumNous/new-api/setting/operation_setting"
	"github.com/QuantumNous/new-api/setting/ratio_setting"
)

// Image studio jobs: validation and submission (this file) and background
// execution (image_studio_runner.go).
//
// A job is executed by calling the gateway's own /v1/images/generations or
// /v1/images/edits chain in process, as the session user and the group the
// admin bound for Images (ImageStudioGroup)
// (see router/image_studio_engine.go), so channel selection, pre-consume,
// settlement, refunds and the consume log are exactly those of an API call.
// Nothing in this package touches billing code.

var (
	// ErrImageStudioModuleDisabled: the images module is switched off.
	ErrImageStudioModuleDisabled = errors.New("image studio is disabled")
	// ErrImageSourceUnsupported: the edit source cannot be read by the server.
	ErrImageSourceUnsupported = errors.New("image source is not supported")
	// ErrImageModelUnpriced: the relay would refuse the model for lack of a price.
	ErrImageModelUnpriced = errors.New("image model has no price")
	// ErrImageGroupNotConfigured: no group is bound for Images, so no job may start.
	ErrImageGroupNotConfigured = errors.New("image studio group is not configured")
)

// ImageStudioGroup is the one group every image job runs in: the admin binds
// it in the image studio setting, and it overrides the user's own group and
// usable groups. It is "" while nothing valid is bound (empty, "auto", or a
// group that no longer exists), which means image generation is off.
func ImageStudioGroup() string {
	group := operation_setting.GetImageStudioSetting().Group
	if group == "" || group == "auto" || !ratio_setting.ContainsGroupRatio(group) {
		return ""
	}
	return group
}

// ImageJobInvalidError names the request field that was refused.
type ImageJobInvalidError struct{ Field string }

func (e *ImageJobInvalidError) Error() string { return "invalid image job: " + e.Field }

func invalidImageJob(field string) error { return &ImageJobInvalidError{Field: field} }

// ImageStudioRelayRequest is one in-process gateway call.
type ImageStudioRelayRequest struct {
	UserID         int
	Group          string
	Path           string
	ContentType    string
	Body           []byte
	ClientIP       string
	AcceptLanguage string
}

// ImageStudioRelayResponse is what the gateway chain answered. Quota is the
// request's consumed quota as the consume log recorded it, nil when no
// consume record was produced (a failed request, or a plugin task whose bill
// is settled later).
type ImageStudioRelayResponse struct {
	Status    int
	Body      []byte
	RequestID string
	Quota     *int
}

// ImageStudioRelayFunc performs one in-process image request. The router
// package provides it, which keeps this package free of router imports.
type ImageStudioRelayFunc func(ctx context.Context, req ImageStudioRelayRequest) ImageStudioRelayResponse

var imageStudioRelay atomic.Pointer[ImageStudioRelayFunc]

// SetImageStudioRelay installs the in-process gateway call.
func SetImageStudioRelay(fn ImageStudioRelayFunc) {
	if fn == nil {
		imageStudioRelay.Store(nil)
		return
	}
	imageStudioRelay.Store(&fn)
}

// ImageStudioPriceCheck tells whether the relay's pricing accepts a model
// (relay/helper.ModelPriceConfigured). The router installs it, because this
// package cannot import relay/helper. Without one every model counts as priced.
type ImageStudioPriceCheck func(modelName string, acceptUnsetRatio bool) bool

var imageStudioPriceCheck atomic.Pointer[ImageStudioPriceCheck]

// SetImageStudioPriceCheck installs the pricing lookup of the relay.
func SetImageStudioPriceCheck(fn ImageStudioPriceCheck) {
	if fn == nil {
		imageStudioPriceCheck.Store(nil)
		return
	}
	imageStudioPriceCheck.Store(&fn)
}

// ImageStudioModelPriced reports whether a job of this model would get past
// the relay's price lookup. acceptUnsetRatio is the user's own setting.
func ImageStudioModelPriced(modelName string, acceptUnsetRatio bool) bool {
	check := imageStudioPriceCheck.Load()
	return check == nil || (*check)(modelName, acceptUnsetRatio)
}

// UnpricedImageStudioModels lists the configured image studio models that the
// relay would refuse for lack of a price (for the admin settings page).
func UnpricedImageStudioModels() []string {
	unpriced := []string{}
	for _, entry := range operation_setting.GetImageStudioSetting().Models {
		if !ImageStudioModelPriced(entry.Model, false) {
			unpriced = append(unpriced, entry.Model)
		}
	}
	return unpriced
}

// ImageStudioJobRequest is a user's request to generate or edit images.
type ImageStudioJobRequest struct {
	UserID         int
	IdempotencyKey string
	Prompt         string
	Model          string
	Size           string
	Quality        string
	N              int
	// SourceRef (img_… or tpl_N) makes the job an edit of that image.
	SourceRef string
	// CanvasID is the public id of the canvas that receives the results; empty
	// means the active canvas.
	CanvasID string
	// ClientIP and AcceptLanguage are carried to the in-process request only
	// (consume log IP, message language); they are not stored.
	ClientIP       string
	AcceptLanguage string
}

// ImageSourceKind says how the server can read a template's picture.
type ImageSourceKind int

const (
	ImageSourceUnsupported ImageSourceKind = iota
	// ImageSourceSample is an embedded same-site sample (/image-samples/x.webp).
	ImageSourceSample
	// ImageSourceHTTPS is an https URL fetched through the SSRF-protected client.
	ImageSourceHTTPS
)

// ClassifyImageSourceURL decides how a template picture address is read.
func ClassifyImageSourceURL(raw string) ImageSourceKind {
	if imageSamplePathPattern.MatchString(raw) {
		return ImageSourceSample
	}
	if strings.HasPrefix(raw, "https://") && len(raw) <= 2048 && !strings.ContainsAny(raw, " \t\r\n\\") {
		return ImageSourceHTTPS
	}
	return ImageSourceUnsupported
}

var imageStudioRunners sync.WaitGroup

// WaitImageStudioJobs waits for the background jobs of this process to
// finish, up to ctx. Jobs that do not finish are left running in the database
// and are marked interrupted by the reaper once their heartbeat times out.
func WaitImageStudioJobs(ctx context.Context) {
	done := make(chan struct{})
	go func() {
		imageStudioRunners.Wait()
		close(done)
	}()
	select {
	case <-done:
	case <-ctx.Done():
		common.SysError(common.LogText("image studio: stopped waiting for running image jobs"))
	}
}

// CreateImageStudioJob validates a request against the settings, the bound
// group and the source, then stores the job as queued (or returns the job of
// an earlier submission with the same idempotency key, created == false).
// Execution is started with StartImageStudioJob. Every rule is enforced here;
// the web console's disabled states are only a convenience.
func CreateImageStudioJob(req ImageStudioJobRequest) (job *model.ImageJob, created bool, err error) {
	setting := *operation_setting.GetImageStudioSetting()

	group := ImageStudioGroup()
	if group == "" {
		return nil, false, ErrImageGroupNotConfigured
	}
	if !model.IsImageIdempotencyKey(req.IdempotencyKey) {
		return nil, false, invalidImageJob("idempotency_key")
	}
	promptChars := utf8.RuneCountInString(req.Prompt)
	if strings.TrimSpace(req.Prompt) == "" || promptChars > setting.MaxPromptChars {
		return nil, false, invalidImageJob("prompt")
	}
	var entry *operation_setting.ImageStudioModel
	for i := range setting.Models {
		if setting.Models[i].Model == req.Model {
			entry = &setting.Models[i]
			break
		}
	}
	if entry == nil {
		return nil, false, invalidImageJob("model")
	}
	if !slices.Contains(entry.Sizes, req.Size) {
		return nil, false, invalidImageJob("size")
	}
	if !slices.Contains(entry.Qualities, req.Quality) {
		return nil, false, invalidImageJob("quality")
	}
	if req.N < 1 || req.N > entry.MaxN {
		return nil, false, invalidImageJob("n")
	}

	user, err := model.GetUserCache(req.UserID)
	if err != nil {
		return nil, false, err
	}
	// The bound group is the authority: the user's own group and usable groups
	// are not consulted. The model must be enabled in that group.
	if !slices.Contains(GetGroupsEnabledModels([]string{group}), req.Model) {
		return nil, false, invalidImageJob("model")
	}

	kind := model.ImageKindGenerate
	if req.SourceRef != "" {
		kind = model.ImageKindEdit
		if !entry.SupportsEdit {
			return nil, false, invalidImageJob("source_ref")
		}
		if err := checkImageEditSource(req.UserID, req.SourceRef); err != nil {
			return nil, false, err
		}
	}
	if req.CanvasID != "" && !model.IsImageCanvasID(req.CanvasID) {
		return nil, false, invalidImageJob("canvas_id")
	}

	// The relay refuses an unpriced model after the job is accepted, and no retry
	// can help, so say so now: no job row, nothing billed. Read-only lookup.
	if !ImageStudioModelPriced(req.Model, user.GetSetting().AcceptUnsetRatioModel) {
		return nil, false, ErrImageModelUnpriced
	}

	// Generating is billed before the result is stored, so refuse up front
	// when the active storage cannot be used (for example S3 without a bucket).
	if _, err := GetImageStore(ImageStudioStorageDriver()); err != nil {
		return nil, false, ErrImageStudioStorage
	}

	return model.CreateImageJob(model.ImageJobInput{
		UserID:         req.UserID,
		IdempotencyKey: req.IdempotencyKey,
		Kind:           kind,
		Prompt:         req.Prompt,
		Model:          req.Model,
		Size:           req.Size,
		Quality:        req.Quality,
		N:              req.N,
		UsingGroup:     group,
		SourceRef:      req.SourceRef,
		CanvasPublicID: req.CanvasID,
		NodeName:       common.NodeName,
		MaxRunning:     setting.MaxRunningJobsPerUser,
		PerMinute:      setting.JobsPerMinutePerUser,
		MaxImages:      setting.MaxImagesPerUser,
	})
}

// checkImageEditSource verifies, without reading any bytes, that the source
// exists for this user and is something the server can read later: the user's
// own image, or a visible template whose picture is an embedded sample or an
// https address.
func checkImageEditSource(userID int, ref string) error {
	if tid, ok := model.ParseTemplateRef(ref); ok {
		templates, err := model.GetVisibleTemplatesByIDs([]int{tid})
		if err != nil {
			return err
		}
		if len(templates) == 0 {
			return model.ErrImageNotFound
		}
		if ClassifyImageSourceURL(templates[0].ImageUrl) == ImageSourceUnsupported {
			return ErrImageSourceUnsupported
		}
		return nil
	}
	if !model.IsImagePublicID(ref) {
		return invalidImageJob("source_ref")
	}
	_, err := model.GetUserImage(userID, ref)
	return err
}

// StartImageStudioJob runs a created job in the background. The goroutine's
// context is independent of the browser request, so closing the page does not
// cancel the upstream call.
func StartImageStudioJob(job *model.ImageJob, req ImageStudioJobRequest) {
	jobID, userID := job.PublicId, job.UserId
	meta := imageJobMeta{ClientIP: req.ClientIP, AcceptLanguage: req.AcceptLanguage}
	imageStudioRunners.Add(1)
	go func() {
		defer imageStudioRunners.Done()
		defer func() {
			if r := recover(); r != nil {
				// Never print the panic value: it could carry request text.
				common.SysError(fmt.Sprintf("image studio: job %s runner panicked", jobID))
				_, _ = model.FailImageJob(jobID, model.ImageFailureInterrupted, "", nil)
			}
		}()
		runImageStudioJob(jobID, userID, meta)
	}()
}

// imageStudioMaxSourceBytes bounds an edit source read into memory.
const imageStudioMaxSourceBytes = int64(imagestore.MaxObjectBytes)
