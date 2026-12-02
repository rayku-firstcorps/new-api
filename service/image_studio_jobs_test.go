package service

import (
	"bytes"
	"context"
	"encoding/base64"
	"image"
	"image/color"
	"image/png"
	"io"
	"net/http"
	"net/http/httptest"
	"os"
	"path/filepath"
	"strings"
	"sync"
	"testing"
	"testing/fstest"
	"time"

	"github.com/QuantumNous/new-api/common"
	"github.com/QuantumNous/new-api/constant"
	"github.com/QuantumNous/new-api/model"
	"github.com/QuantumNous/new-api/setting/operation_setting"
	"github.com/QuantumNous/new-api/setting/system_setting"
	"github.com/glebarez/sqlite"
	"github.com/stretchr/testify/assert"
	"github.com/stretchr/testify/require"
	"gorm.io/gorm"
)

const jobTestUser = 7

// imageJobFixture is a SQLite database with the image studio tables, a local
// storage directory and a fake in-process relay. It never reaches a provider.
type imageJobFixture struct {
	t     *testing.T
	calls []ImageStudioRelayRequest
	reply func(ctx context.Context, req ImageStudioRelayRequest) ImageStudioRelayResponse
	mu    sync.Mutex
}

func newImageJobFixture(t *testing.T) *imageJobFixture {
	t.Helper()
	db, err := gorm.Open(sqlite.Open("file:"+filepath.Join(t.TempDir(), "jobs.db")+"?_pragma=busy_timeout(10000)"), &gorm.Config{})
	require.NoError(t, err)
	require.NoError(t, db.AutoMigrate(&model.UserImage{}, &model.ImageLink{}, &model.ImageCanvas{}, &model.ImageCanvasItem{},
		&model.ImageCanvasState{}, &model.ImageJob{}, &model.ImageGenerationTemplate{}))

	setting := operation_setting.GetImageStudioSetting()
	previousSetting, previousDB := *setting, model.DB
	previousFetch, previousMB := *system_setting.GetFetchSetting(), constant.MaxFileDownloadMB
	previousBackoff, previousSamples := imageJobRetryBackoff, imageSampleFS.Load()
	InitHttpClient()
	model.DB = db
	setting.StorageDriver, setting.LocalDir = operation_setting.ImageStudioStorageLocal, t.TempDir()
	setting.JobTimeoutSeconds = 60
	imageJobRetryBackoff = 0
	constant.MaxFileDownloadMB = 20
	t.Cleanup(func() {
		model.DB, *setting = previousDB, previousSetting
		*system_setting.GetFetchSetting(), constant.MaxFileDownloadMB = previousFetch, previousMB
		imageJobRetryBackoff = previousBackoff
		imageSampleFS.Store(previousSamples)
		SetImageStudioRelay(nil)
		sqlDB, _ := db.DB()
		require.NoError(t, sqlDB.Close())
	})

	f := &imageJobFixture{t: t}
	SetImageStudioRelay(func(ctx context.Context, req ImageStudioRelayRequest) ImageStudioRelayResponse {
		f.mu.Lock()
		f.calls = append(f.calls, req)
		f.mu.Unlock()
		return f.reply(ctx, req)
	})
	return f
}

func testPNG(t *testing.T, shade uint8) []byte {
	t.Helper()
	img := image.NewRGBA(image.Rect(0, 0, 32, 24))
	for x := range 32 {
		for y := range 24 {
			img.Set(x, y, color.RGBA{R: shade, G: uint8(x * 8), B: uint8(y * 10), A: 255})
		}
	}
	var buf bytes.Buffer
	require.NoError(t, png.Encode(&buf, img))
	return buf.Bytes()
}

func b64Reply(images ...[]byte) []byte {
	entries := make([]string, 0, len(images))
	for _, data := range images {
		entries = append(entries, `{"b64_json":"`+base64.StdEncoding.EncodeToString(data)+`"}`)
	}
	return []byte(`{"created":1,"data":[` + strings.Join(entries, ",") + `]}`)
}

func (f *imageJobFixture) newJob(input model.ImageJobInput) *model.ImageJob {
	f.t.Helper()
	if input.UserID == 0 {
		input.UserID = jobTestUser
	}
	if input.IdempotencyKey == "" {
		key, err := model.NewImagePublicID("")
		require.NoError(f.t, err)
		input.IdempotencyKey = key
	}
	input.Kind, input.Prompt, input.Model = cmpOr(input.Kind, model.ImageKindGenerate), cmpOr(input.Prompt, "a neutral test scene"), cmpOr(input.Model, "test-image")
	input.Size, input.Quality, input.UsingGroup = cmpOr(input.Size, "1024x1024"), cmpOr(input.Quality, "high"), cmpOr(input.UsingGroup, "default")
	if input.N == 0 {
		input.N = 1
	}
	job, created, err := model.CreateImageJob(input)
	require.NoError(f.t, err)
	require.True(f.t, created)
	return job
}

func cmpOr(value, fallback string) string {
	if value == "" {
		return fallback
	}
	return value
}

func (f *imageJobFixture) run(job *model.ImageJob) *model.ImageJob {
	f.t.Helper()
	runImageStudioJob(job.PublicId, job.UserId, imageJobMeta{ClientIP: "203.0.113.9", AcceptLanguage: "en"})
	done, err := model.GetImageJob(job.UserId, job.PublicId)
	require.NoError(f.t, err)
	return done
}

func (f *imageJobFixture) callCount() int {
	f.mu.Lock()
	defer f.mu.Unlock()
	return len(f.calls)
}

func intPtr(v int) *int { return &v }

func TestImageJobStoresBilledResults(t *testing.T) {
	f := newImageJobFixture(t)
	first, second := testPNG(t, 10), testPNG(t, 200)
	f.reply = func(_ context.Context, req ImageStudioRelayRequest) ImageStudioRelayResponse {
		return ImageStudioRelayResponse{Status: 200, Body: b64Reply(first, second), RequestID: "req-abc_1", Quota: intPtr(40001)}
	}
	canvas, err := model.GetActiveImageCanvas(jobTestUser)
	require.NoError(t, err)
	job := f.newJob(model.ImageJobInput{N: 2})
	done := f.run(job)

	require.Equal(t, model.ImageJobSucceeded, done.Status, done.FailureReason)
	assert.Equal(t, "req-abc_1", done.RequestId)
	require.NotNil(t, done.Quota)
	assert.Equal(t, 40001, *done.Quota)
	refs := done.ResultRefList()
	require.Len(t, refs, 2)

	// The relay got the generation request as the job's user and group, with no response_format.
	require.Equal(t, 1, f.callCount())
	call := f.calls[0]
	assert.Equal(t, "/v1/images/generations", call.Path)
	assert.Equal(t, jobTestUser, call.UserID)
	assert.Equal(t, "default", call.Group)
	assert.Equal(t, "203.0.113.9", call.ClientIP)
	var sent map[string]any
	require.NoError(t, common.Unmarshal(call.Body, &sent))
	assert.Equal(t, map[string]any{"model": "test-image", "prompt": "a neutral test scene", "n": float64(2), "size": "1024x1024", "quality": "high"}, sent)

	// Remainder rule: shares add up to the request's quota, extra units go first.
	images, err := model.GetUserImagesByRefs(jobTestUser, refs)
	require.NoError(t, err)
	require.Len(t, images, 2)
	require.NotNil(t, images[0].Quota)
	require.NotNil(t, images[1].Quota)
	assert.Equal(t, []int{20001, 20000}, []int{*images[0].Quota, *images[1].Quota})
	for _, img := range images {
		assert.Equal(t, model.ImageKindGenerate, img.Kind)
		assert.Equal(t, "req-abc_1", img.RequestId)
		assert.Equal(t, job.PublicId, img.JobPublicId)
		assert.Equal(t, 32, img.Width, "dimensions come from the file")
		reader, err := OpenUserImageFile(t.Context(), &img, false)
		require.NoError(t, err)
		data, _ := io.ReadAll(reader)
		_ = reader.Close()
		assert.NotEmpty(t, data)
	}

	// Results landed on the canvas that was active at submission.
	full, err := model.GetImageCanvas(jobTestUser, canvas.Id)
	require.NoError(t, err)
	assert.Len(t, full.Items, 2)
}

func TestImageJobReadsResponsesByPayload(t *testing.T) {
	good := testPNG(t, 50)
	encoded := base64.StdEncoding.EncodeToString(good)
	imageServer := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		w.Header().Set("Content-Type", "image/png")
		_, _ = w.Write(good)
	}))
	defer imageServer.Close()

	for name, tc := range map[string]struct {
		body   string
		images int
		reason string
	}{
		"single object":        {body: `{"data":{"b64_json":"` + encoded + `"}}`, images: 1},
		"data url prefix":      {body: `{"data":[{"b64_json":"data:image/png;base64,` + encoded + `"}]}`, images: 1},
		"url entries":          {body: `{"data":[{"url":"` + imageServer.URL + `/a.png"},{"url":"` + imageServer.URL + `/b.png"}]}`, images: 2},
		"split url and b64":    {body: `{"data":[{"url":"` + imageServer.URL + `/a.png"},{"b64_json":"` + encoded + `"}]}`, images: 1},
		"payload-less entries": {body: `{"data":[{"revised_prompt":"x"},{}]}`, reason: model.ImageFailureInvalidResponse},
		"empty data":           {body: `{"data":[]}`, reason: model.ImageFailureInvalidResponse},
		"not an image":         {body: `{"data":[{"b64_json":"` + base64.StdEncoding.EncodeToString([]byte("<svg/>")) + `"}]}`, reason: model.ImageFailureInvalidResponse},
		"not json":             {body: `<html>`, reason: model.ImageFailureInvalidResponse},
	} {
		t.Run(name, func(t *testing.T) {
			f := newImageJobFixture(t)
			system_setting.GetFetchSetting().EnableSSRFProtection = false // the fake image host is on loopback
			f.reply = func(context.Context, ImageStudioRelayRequest) ImageStudioRelayResponse {
				return ImageStudioRelayResponse{Status: 200, Body: []byte(tc.body), RequestID: "req-1", Quota: intPtr(100)}
			}
			done := f.run(f.newJob(model.ImageJobInput{N: 2}))
			if tc.reason != "" {
				assert.Equal(t, model.ImageJobFailed, done.Status)
				assert.Equal(t, tc.reason, done.FailureReason)
				// The request was billed: its id and quota stay with the job.
				assert.Equal(t, "req-1", done.RequestId)
				require.NotNil(t, done.Quota)
				assert.Equal(t, 100, *done.Quota)
				return
			}
			require.Equal(t, model.ImageJobSucceeded, done.Status, done.FailureReason)
			assert.Len(t, done.ResultRefList(), tc.images)
		})
	}
}

func TestImageJobFailureReasons(t *testing.T) {
	for name, tc := range map[string]struct {
		status int
		body   string
		reason string
	}{
		"quota":                {403, `{"error":{"message":"your balance is empty","code":"insufficient_user_quota"}}`, model.ImageFailureQuota},
		"pre-consume":          {403, `{"error":{"code":"pre_consume_token_quota_failed"}}`, model.ImageFailureQuota},
		"moderation":           {400, `{"error":{"message":"rejected: a neutral test scene","code":"moderation_blocked"}}`, model.ImageFailureContentPolicy},
		"sensitive words":      {400, `{"error":{"code":"sensitive_words_detected"}}`, model.ImageFailureContentPolicy},
		"upstream 500":         {500, `{"error":{"message":"boom","code":"do_request_failed"}}`, model.ImageFailureUpstream},
		"upstream no body":     {502, ``, model.ImageFailureUpstream},
		"gateway timeout":      {504, `{"error":{"code":"x"}}`, model.ImageFailureTimeout},
		"price not configured": {400, `{"error":{"message":"price not configured for a neutral test scene","code":"model_price_error"}}`, model.ImageFailureModelUnavailable},
		"rate limited":         {429, `{"error":{"code":"rate_limit"}}`, model.ImageFailureUpstream},
		"unknown numeric code": {400, `{"error":{"code":42}}`, model.ImageFailureUpstream},
	} {
		t.Run(name, func(t *testing.T) {
			f := newImageJobFixture(t)
			f.reply = func(context.Context, ImageStudioRelayRequest) ImageStudioRelayResponse {
				return ImageStudioRelayResponse{Status: tc.status, Body: []byte(tc.body), RequestID: "req-2"}
			}
			done := f.run(f.newJob(model.ImageJobInput{}))
			assert.Equal(t, model.ImageJobFailed, done.Status)
			assert.Equal(t, tc.reason, done.FailureReason)
			assert.Nil(t, done.Quota, "a refused request has no charge")
			assert.NotContains(t, done.RequestId+done.FailureReason, "a neutral test scene")
			images, _, err := model.ListUserImages(jobTestUser, model.ImageListFilter{})
			require.NoError(t, err)
			assert.Empty(t, images)
		})
	}
}

func TestImageJobTimeoutAndPanic(t *testing.T) {
	f := newImageJobFixture(t)
	operation_setting.GetImageStudioSetting().JobTimeoutSeconds = 1
	f.reply = func(ctx context.Context, _ ImageStudioRelayRequest) ImageStudioRelayResponse {
		<-ctx.Done() // the relay gives up when the job's own deadline passes
		return ImageStudioRelayResponse{Status: 500, Body: []byte(`{"error":{"code":"do_request_failed"}}`), RequestID: "req-3"}
	}
	done := f.run(f.newJob(model.ImageJobInput{}))
	assert.Equal(t, model.ImageFailureTimeout, done.FailureReason)

	f.reply = func(context.Context, ImageStudioRelayRequest) ImageStudioRelayResponse {
		panic("boom with a neutral test scene")
	}
	job := f.newJob(model.ImageJobInput{})
	StartImageStudioJob(job, ImageStudioJobRequest{})
	imageStudioRunners.Wait()
	after, err := model.GetImageJob(jobTestUser, job.PublicId)
	require.NoError(t, err)
	assert.Equal(t, model.ImageJobFailed, after.Status)
	assert.Equal(t, model.ImageFailureInterrupted, after.FailureReason)
}

// A billed request whose files cannot be stored is a storage_error that keeps
// the request id and quota, and leaves no half-written library rows behind.
func TestImageJobStorageErrorKeepsTheCharge(t *testing.T) {
	f := newImageJobFixture(t)
	blocker := filepath.Join(t.TempDir(), "not-a-directory")
	require.NoError(t, os.WriteFile(blocker, []byte("x"), 0o600))
	operation_setting.GetImageStudioSetting().LocalDir = blocker
	f.reply = func(context.Context, ImageStudioRelayRequest) ImageStudioRelayResponse {
		return ImageStudioRelayResponse{Status: 200, Body: b64Reply(testPNG(t, 1)), RequestID: "req-4", Quota: intPtr(777)}
	}
	done := f.run(f.newJob(model.ImageJobInput{}))
	assert.Equal(t, model.ImageJobFailed, done.Status)
	assert.Equal(t, model.ImageFailureStorage, done.FailureReason)
	assert.Equal(t, "req-4", done.RequestId)
	require.NotNil(t, done.Quota)
	assert.Equal(t, 777, *done.Quota)
	images, _, err := model.ListUserImages(jobTestUser, model.ImageListFilter{})
	require.NoError(t, err)
	assert.Empty(t, images)
}

func TestImageJobEditSources(t *testing.T) {
	f := newImageJobFixture(t)
	f.reply = func(context.Context, ImageStudioRelayRequest) ImageStudioRelayResponse {
		return ImageStudioRelayResponse{Status: 200, Body: b64Reply(testPNG(t, 99)), RequestID: "req-5", Quota: intPtr(10)}
	}
	sourceBytes := testPNG(t, 7)
	owned, _, err := SaveUserImage(t.Context(), SaveUserImageInput{UserID: jobTestUser, Kind: model.ImageKindUpload, Data: sourceBytes})
	require.NoError(t, err)

	SetImageSampleFS(fstest.MapFS{"image-samples/lighthouse.webp": {Data: sourceBytes}})
	template := model.ImageGenerationTemplate{Title: "t", Prompt: "p", ImageUrl: "/image-samples/lighthouse.webp", Visible: true}
	require.NoError(t, model.DB.Create(&template).Error)
	missing := model.ImageGenerationTemplate{Title: "m", Prompt: "p", ImageUrl: "/image-samples/missing.webp", Visible: true}
	require.NoError(t, model.DB.Create(&missing).Error)

	canvas, err := model.GetActiveImageCanvas(jobTestUser)
	require.NoError(t, err)

	t.Run("own image becomes a multipart edit with links and canvas members", func(t *testing.T) {
		done := f.run(f.newJob(model.ImageJobInput{Kind: model.ImageKindEdit, SourceRef: owned.PublicId}))
		require.Equal(t, model.ImageJobSucceeded, done.Status, done.FailureReason)
		call := f.calls[len(f.calls)-1]
		assert.Equal(t, "/v1/images/edits", call.Path)
		assert.True(t, strings.HasPrefix(call.ContentType, "multipart/form-data; boundary="))
		body := string(call.Body)
		assert.Contains(t, body, `name="image"; filename="image.png"`)
		assert.Contains(t, body, "Content-Type: image/png")
		assert.Contains(t, body, `name="prompt"`)
		assert.NotContains(t, body, "response_format")
		assert.True(t, bytes.Contains(call.Body, sourceBytes), "the stored source bytes are sent")

		result := done.ResultRefList()[0]
		links, err := model.GetImageLinks(jobTestUser, []string{result})
		require.NoError(t, err)
		assert.Equal(t, []model.ImageLinkPair{{FromRef: owned.PublicId, ToRef: result}}, links)
		full, err := model.GetImageCanvas(jobTestUser, canvas.Id)
		require.NoError(t, err)
		refs := []string{}
		for _, item := range full.Items {
			refs = append(refs, item.ImageRef)
		}
		assert.ElementsMatch(t, []string{owned.PublicId, result}, refs)
	})

	t.Run("embedded sample", func(t *testing.T) {
		done := f.run(f.newJob(model.ImageJobInput{Kind: model.ImageKindEdit, SourceRef: model.TemplateRef(template.Id)}))
		require.Equal(t, model.ImageJobSucceeded, done.Status, done.FailureReason)
		links, err := model.GetImageLinks(jobTestUser, done.ResultRefList())
		require.NoError(t, err)
		require.Len(t, links, 1)
		assert.Equal(t, model.TemplateRef(template.Id), links[0].FromRef)
	})

	t.Run("unreadable source never reaches the upstream", func(t *testing.T) {
		before := f.callCount()
		done := f.run(f.newJob(model.ImageJobInput{Kind: model.ImageKindEdit, SourceRef: model.TemplateRef(missing.Id)}))
		assert.Equal(t, model.ImageFailureSourceUnavailable, done.FailureReason)
		assert.Equal(t, before, f.callCount())
	})
}

func TestImageJobCanceledWhileQueuedIsNotRun(t *testing.T) {
	f := newImageJobFixture(t)
	f.reply = func(context.Context, ImageStudioRelayRequest) ImageStudioRelayResponse {
		t.Error("a canceled job must not reach the upstream")
		return ImageStudioRelayResponse{Status: 500}
	}
	job := f.newJob(model.ImageJobInput{})
	_, err := model.CancelQueuedImageJob(jobTestUser, job.PublicId)
	require.NoError(t, err)
	done := f.run(job)
	assert.Equal(t, model.ImageJobCanceled, done.Status)
}

func TestWaitImageStudioJobsWaitsForRunners(t *testing.T) {
	f := newImageJobFixture(t)
	release := make(chan struct{})
	f.reply = func(context.Context, ImageStudioRelayRequest) ImageStudioRelayResponse {
		<-release
		return ImageStudioRelayResponse{Status: 200, Body: b64Reply(testPNG(t, 3)), RequestID: "req-6", Quota: intPtr(5)}
	}
	job := f.newJob(model.ImageJobInput{})
	StartImageStudioJob(job, ImageStudioJobRequest{})

	short, cancel := context.WithTimeout(t.Context(), 50*time.Millisecond)
	WaitImageStudioJobs(short)
	cancel()
	running, err := model.GetImageJob(jobTestUser, job.PublicId)
	require.NoError(t, err)
	assert.NotEqual(t, model.ImageJobSucceeded, running.Status, "a wait that times out leaves the job running")

	close(release)
	WaitImageStudioJobs(t.Context())
	done, err := model.GetImageJob(jobTestUser, job.PublicId)
	require.NoError(t, err)
	assert.Equal(t, model.ImageJobSucceeded, done.Status)
}

func TestClassifyImageSourceURL(t *testing.T) {
	for raw, want := range map[string]ImageSourceKind{
		"/image-samples/a-b1.webp":      ImageSourceSample,
		"https://cdn.example.com/a.png": ImageSourceHTTPS,
		"http://cdn.example.com/a.png":  ImageSourceUnsupported,
		"//cdn.example.com/a.png":       ImageSourceUnsupported,
		"/api/images/img_x/file":        ImageSourceUnsupported,
		"/image-samples/../a.webp":      ImageSourceUnsupported,
		"https://a.example/x y":         ImageSourceUnsupported,
		"file:///etc/passwd":            ImageSourceUnsupported,
		"":                              ImageSourceUnsupported,
	} {
		assert.Equal(t, want, ClassifyImageSourceURL(raw), raw)
	}
}
