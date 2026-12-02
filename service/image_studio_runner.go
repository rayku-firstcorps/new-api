package service

import (
	"bytes"
	"context"
	"encoding/base64"
	"errors"
	"io"
	"mime/multipart"
	"net/http"
	"net/textproto"
	"strconv"
	"strings"
	"time"

	"github.com/QuantumNous/new-api/common"
	"github.com/QuantumNous/new-api/model"
	"github.com/QuantumNous/new-api/relaykit/dto"
	"github.com/QuantumNous/new-api/relaykit/types"
	"github.com/QuantumNous/new-api/service/imagestore"
	"github.com/QuantumNous/new-api/setting/operation_setting"

	"github.com/tidwall/gjson"
)

// Tunables kept as variables so tests can shorten them.
var (
	imageJobHeartbeatInterval = 10 * time.Second
	imageJobRetryBackoff      = 300 * time.Millisecond
)

const (
	imageJobSaveAttempts   = 3
	imageJobSaveTimeout    = 2 * time.Minute
	imageJobDefaultTimeout = 300 * time.Second
	imageGenerationsPath   = "/v1/images/generations"
	imageEditsPath         = "/v1/images/edits"
)

type imageJobMeta struct {
	ClientIP       string
	AcceptLanguage string
}

// imageJobFailure is the enum reason plus what billing left behind.
type imageJobFailure struct {
	Reason    string
	RequestID string
	Quota     *int
}

// runImageStudioJob executes one job to a final state. It never returns an
// error: every outcome is written to the job row, and nothing that could carry
// the prompt (request bodies, upstream error text) is logged or stored.
func runImageStudioJob(jobID string, userID int, meta imageJobMeta) {
	setting := *operation_setting.GetImageStudioSetting()
	timeout := time.Duration(setting.JobTimeoutSeconds) * time.Second
	if timeout <= 0 {
		timeout = imageJobDefaultTimeout
	}
	ctx, cancel := context.WithTimeout(context.Background(), timeout)
	defer cancel()

	claimed, err := model.ClaimImageJob(jobID, common.NodeName)
	if err != nil {
		common.SysError("image studio: could not claim job " + jobID)
		return
	}
	if !claimed {
		return // canceled while queued
	}
	stopHeartbeat := startImageJobHeartbeat(jobID)
	defer stopHeartbeat()

	job, err := model.GetImageJob(userID, jobID)
	if err != nil {
		finishImageJobFailed(jobID, imageJobFailure{Reason: model.ImageFailureInterrupted})
		return
	}

	request, failure := buildImageRelayRequest(ctx, job, meta)
	if failure != nil {
		finishImageJobFailed(jobID, *failure)
		return
	}
	relay := imageStudioRelay.Load()
	if relay == nil {
		finishImageJobFailed(jobID, imageJobFailure{Reason: model.ImageFailureUpstream})
		return
	}
	response := (*relay)(ctx, request)
	succeeded := response.Status >= 200 && response.Status <= 299
	if ctx.Err() != nil && (!succeeded || !hasImagePayload(response.Body)) {
		// The job's own deadline passed: an aborted request answers with an
		// error or, for a task plugin that stopped waiting, with nothing.
		finishImageJobFailed(jobID, imageJobFailure{Reason: model.ImageFailureTimeout, RequestID: response.RequestID})
		return
	}
	if !succeeded {
		finishImageJobFailed(jobID, imageJobFailure{
			Reason:    mapImageRelayFailure(response.Status, response.Body),
			RequestID: response.RequestID,
		})
		return
	}

	// From here on the request is billed: whatever happens, keep the request id
	// and quota with the job so the charge can be found in the usage log.
	saveCtx, cancelSave := context.WithTimeout(context.WithoutCancel(ctx), imageJobSaveTimeout)
	defer cancelSave()
	outcome, failure := storeImageRelayResult(saveCtx, job, response)
	if failure != nil {
		finishImageJobFailed(jobID, *failure)
		return
	}
	completeImageJob(saveCtx, job, outcome)
}

func startImageJobHeartbeat(jobID string) (stop func()) {
	done := make(chan struct{})
	stopped := make(chan struct{})
	go func() {
		defer close(stopped)
		ticker := time.NewTicker(imageJobHeartbeatInterval)
		defer ticker.Stop()
		for {
			select {
			case <-done:
				return
			case <-ticker.C:
				if err := model.HeartbeatImageJob(jobID); err != nil {
					common.SysError("image studio: heartbeat failed for job " + jobID)
				}
			}
		}
	}()
	return func() {
		close(done)
		<-stopped
	}
}

// finishImageJobFailed records the failure, retrying the write a few times:
// losing it would leave a finished request looking like it is still running
// until the reaper marks it interrupted.
func finishImageJobFailed(jobID string, failure imageJobFailure) {
	var err error
	for attempt := range imageJobSaveAttempts {
		if _, err = model.FailImageJob(jobID, failure.Reason, failure.RequestID, failure.Quota); err == nil {
			// Job id and enum reason only: no prompt, no upstream text.
			common.SysLog("image studio: job " + jobID + " failed: " + failure.Reason)
			return
		}
		time.Sleep(imageJobRetryBackoff * time.Duration(attempt+1))
	}
	common.SysError("image studio: could not record the failure of job " + jobID)
}

// buildImageRelayRequest turns the job into the request a client would send to
// /v1/images/generations (JSON) or /v1/images/edits (multipart). No
// response_format is sent: newer image models reject it, and both b64_json and
// url answers are handled.
func buildImageRelayRequest(ctx context.Context, job *model.ImageJob, meta imageJobMeta) (ImageStudioRelayRequest, *imageJobFailure) {
	request := ImageStudioRelayRequest{
		UserID:         job.UserId,
		Group:          job.UsingGroup,
		ClientIP:       meta.ClientIP,
		AcceptLanguage: meta.AcceptLanguage,
	}
	if job.Kind != model.ImageKindEdit {
		body, err := common.Marshal(map[string]any{
			"model":   job.Model,
			"prompt":  string(job.Prompt),
			"n":       job.N,
			"size":    job.Size,
			"quality": job.Quality,
		})
		if err != nil {
			return request, &imageJobFailure{Reason: model.ImageFailureUpstream}
		}
		request.Path, request.ContentType, request.Body = imageGenerationsPath, "application/json", body
		return request, nil
	}

	source, failure := loadImageEditSource(ctx, job)
	if failure != nil {
		return request, failure
	}
	info, err := imagestore.Inspect(source)
	if err != nil {
		return request, &imageJobFailure{Reason: model.ImageFailureSourceUnavailable}
	}
	var form bytes.Buffer
	writer := multipart.NewWriter(&form)
	for name, value := range map[string]string{
		"model":   job.Model,
		"prompt":  string(job.Prompt),
		"n":       strconv.Itoa(job.N),
		"size":    job.Size,
		"quality": job.Quality,
	} {
		if err := writer.WriteField(name, value); err != nil {
			return request, &imageJobFailure{Reason: model.ImageFailureUpstream}
		}
	}
	header := textproto.MIMEHeader{}
	header.Set("Content-Disposition", `form-data; name="image"; filename="image.`+ImageFileExtension(info.Format)+`"`)
	header.Set("Content-Type", imagestore.ContentType(info.Format))
	part, err := writer.CreatePart(header)
	if err != nil {
		return request, &imageJobFailure{Reason: model.ImageFailureUpstream}
	}
	if _, err := part.Write(source); err != nil {
		return request, &imageJobFailure{Reason: model.ImageFailureUpstream}
	}
	if err := writer.Close(); err != nil {
		return request, &imageJobFailure{Reason: model.ImageFailureUpstream}
	}
	request.Path, request.ContentType, request.Body = imageEditsPath, writer.FormDataContentType(), form.Bytes()
	return request, nil
}

// loadImageEditSource reads the source picture: the user's own image from
// storage, an embedded sample from the frontend build, or an https template
// picture through the SSRF-protected download path (size-limited, checked by
// magic number afterwards).
func loadImageEditSource(ctx context.Context, job *model.ImageJob) ([]byte, *imageJobFailure) {
	unavailable := &imageJobFailure{Reason: model.ImageFailureSourceUnavailable}
	if tid, ok := model.ParseTemplateRef(job.SourceRef); ok {
		templates, err := model.GetVisibleTemplatesByIDs([]int{tid})
		if err != nil || len(templates) == 0 {
			return nil, unavailable
		}
		address := templates[0].ImageUrl
		switch ClassifyImageSourceURL(address) {
		case ImageSourceSample:
			data, err := ReadImageSample(address, imageStudioMaxSourceBytes)
			if err != nil {
				return nil, unavailable
			}
			return data, nil
		case ImageSourceHTTPS:
			data, err := downloadImageBytes(address)
			if err != nil {
				return nil, unavailable
			}
			return data, nil
		}
		return nil, unavailable
	}
	img, err := model.GetUserImage(job.UserId, job.SourceRef)
	if err != nil {
		return nil, unavailable
	}
	reader, err := OpenUserImageFile(ctx, img, false)
	if err != nil {
		return nil, unavailable
	}
	defer reader.Close()
	data, err := io.ReadAll(io.LimitReader(reader, imageStudioMaxSourceBytes+1))
	if err != nil || int64(len(data)) > imageStudioMaxSourceBytes {
		return nil, unavailable
	}
	return data, nil
}

// downloadImageBytes fetches an https image only through the SSRF-protected
// download path (GetImageFromUrl), which also limits the size.
func downloadImageBytes(address string) ([]byte, error) {
	_, encoded, err := GetImageFromUrl(address)
	if err != nil {
		return nil, err
	}
	return base64.StdEncoding.DecodeString(encoded)
}

// Upstream error codes, as the relay reports them, that mean "the content was
// refused" or "the account cannot pay". Only codes are read, never messages.
var (
	imageContentPolicyCodes = []string{
		"moderation_blocked", "content_policy_violation", "content_filter", "sensitive_words_detected",
		"request_rejected", "response_rejected", "safety", "image_content_policy_violation",
	}
	imageQuotaCodes = []string{"insufficient_user_quota", "pre_consume_token_quota_failed", "insufficient_quota"}
	// The model lost its price after the job was accepted (types.ErrorCodeModelPriceError).
	imageUnavailableCodes = []string{string(types.ErrorCodeModelPriceError)}
)

// mapImageRelayFailure maps a non-2xx gateway answer to a failure reason from
// its status and error code only; the message is never read.
func mapImageRelayFailure(status int, body []byte) string {
	code := strings.ToLower(gjson.GetBytes(body, "error.code").String())
	switch {
	case containsString(imageQuotaCodes, code):
		return model.ImageFailureQuota
	case containsString(imageUnavailableCodes, code):
		return model.ImageFailureModelUnavailable
	case containsString(imageContentPolicyCodes, code):
		return model.ImageFailureContentPolicy
	case status == http.StatusRequestTimeout || status == http.StatusGatewayTimeout || status == 524:
		return model.ImageFailureTimeout
	}
	return model.ImageFailureUpstream
}

func containsString(list []string, s string) bool {
	for _, item := range list {
		if item == s {
			return true
		}
	}
	return false
}

// imageResponsePayloads reads the answer by its payloads, not its shape:
// `data` may be an array or a single object, and one image may be split into a
// url entry and a b64_json entry (billing counts max(urls, b64s), and so do
// we). It returns the b64_json entries or the urls, whichever is longer.
func imageResponsePayloads(body []byte) (b64s, urls []string) {
	data := gjson.GetBytes(body, "data")
	var entries []gjson.Result
	switch {
	case data.IsArray():
		entries = data.Array()
	case data.IsObject():
		entries = []gjson.Result{data}
	}
	for _, entry := range entries {
		if v := entry.Get("b64_json").String(); v != "" {
			b64s = append(b64s, v)
		}
		if v := entry.Get("url").String(); v != "" {
			urls = append(urls, v)
		}
	}
	return b64s, urls
}

func hasImagePayload(body []byte) bool {
	b64s, urls := imageResponsePayloads(body)
	return len(b64s)+len(urls) > 0
}

// storeImageRelayResult decodes the images of a successful answer and stores
// their files. The request is already billed, so every failure from here on is
// returned with the request id and quota attached.
func storeImageRelayResult(ctx context.Context, job *model.ImageJob, response ImageStudioRelayResponse) (*model.ImageJobOutcome, *imageJobFailure) {
	billed := func(reason string) *imageJobFailure {
		return &imageJobFailure{Reason: reason, RequestID: response.RequestID, Quota: response.Quota}
	}
	b64s, urls := imageResponsePayloads(response.Body)
	count := max(len(b64s), len(urls))
	if count == 0 {
		return nil, billed(model.ImageFailureInvalidResponse)
	}
	count = min(count, dto.MaxImageN)

	shares := model.SplitImageQuota(response.Quota, count)
	staged := make([]*StagedUserImage, 0, count)
	discard := func() {
		for _, s := range staged {
			s.Discard(ctx)
		}
	}
	for i := range count {
		data, err := decodeImagePayload(b64s, urls, i)
		if err != nil {
			continue // an unreadable entry is skipped; at least one must be good
		}
		in := SaveUserImageInput{
			UserID:      job.UserId,
			Kind:        job.Kind,
			Prompt:      string(job.Prompt),
			Model:       job.Model,
			Size:        job.Size,
			Quality:     job.Quality,
			UsingGroup:  job.UsingGroup,
			JobPublicID: job.PublicId,
			RequestID:   response.RequestID,
			Quota:       shares[i],
			Data:        data,
		}
		img, err := stageWithRetry(ctx, in)
		if errors.Is(err, ErrImageStudioStorage) || (err != nil && !errors.Is(err, ErrImageStudioUnsupportedFile) && !errors.Is(err, ErrImageStudioFileTooLarge)) {
			discard()
			return nil, billed(model.ImageFailureStorage)
		}
		if err != nil {
			continue // not a usable image
		}
		staged = append(staged, img)
	}
	if len(staged) == 0 {
		return nil, billed(model.ImageFailureInvalidResponse)
	}
	// Quota shares were computed over the returned count; if entries were
	// skipped, recompute over what is kept so the shares still add up.
	if len(staged) != count {
		shares = model.SplitImageQuota(response.Quota, len(staged))
		for i, img := range staged {
			img.Row.Quota = shares[i]
		}
	}
	rows := make([]model.UserImage, 0, len(staged))
	for _, img := range staged {
		rows = append(rows, *img.Row)
	}
	return &model.ImageJobOutcome{Images: rows, RequestID: response.RequestID, Quota: response.Quota}, nil
}

// stageWithRetry stores one image, retrying storage failures a few times: the
// result is paid for and cannot be fetched again.
func stageWithRetry(ctx context.Context, in SaveUserImageInput) (*StagedUserImage, error) {
	var err error
	for attempt := range imageJobSaveAttempts {
		var staged *StagedUserImage
		staged, err = StageUserImage(ctx, in)
		if err == nil {
			return staged, nil
		}
		if !errors.Is(err, ErrImageStudioStorage) {
			return nil, err
		}
		time.Sleep(imageJobRetryBackoff * time.Duration(attempt+1))
	}
	return nil, err
}

// decodeImagePayload returns the bytes of the i-th image: the b64_json entry
// when those are the longer list, otherwise the url (downloaded only through
// the SSRF-protected path).
func decodeImagePayload(b64s, urls []string, i int) ([]byte, error) {
	if len(b64s) >= len(urls) {
		raw := b64s[i]
		if _, after, found := strings.Cut(raw, ","); found && strings.HasPrefix(raw, "data:") {
			raw = after
		}
		return base64.StdEncoding.DecodeString(raw)
	}
	return downloadImageBytes(urls[i])
}

// completeImageJob writes the results and the final state in one transaction,
// retrying a few times. If it cannot, the stored files are removed again and
// the job fails as storage_error with its request id (the charge stands).
func completeImageJob(ctx context.Context, job *model.ImageJob, outcome *model.ImageJobOutcome) {
	var err error
	for attempt := range imageJobSaveAttempts {
		if _, err = model.CompleteImageJob(job.UserId, job.PublicId, *outcome); err == nil {
			return
		}
		if errors.Is(err, model.ErrImageJobFinished) {
			break
		}
		time.Sleep(imageJobRetryBackoff * time.Duration(attempt+1))
	}
	DeleteUserImageFiles(ctx, outcome.Images)
	common.SysError("image studio: could not save the results of job " + job.PublicId)
	finishImageJobFailed(job.PublicId, imageJobFailure{
		Reason: model.ImageFailureStorage, RequestID: outcome.RequestID, Quota: outcome.Quota,
	})
}
