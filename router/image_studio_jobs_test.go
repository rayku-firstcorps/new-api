package router

import (
	"bytes"
	"context"
	"encoding/base64"
	"image"
	"image/color"
	"image/png"
	"io"
	"mime"
	"mime/multipart"
	"net/http"
	"net/http/httptest"
	"reflect"
	"runtime"
	"strconv"
	"strings"
	"sync"
	"testing"
	"time"

	"github.com/QuantumNous/new-api/common"
	"github.com/QuantumNous/new-api/constant"
	"github.com/QuantumNous/new-api/controller"
	"github.com/QuantumNous/new-api/middleware"
	"github.com/QuantumNous/new-api/model"
	"github.com/QuantumNous/new-api/relay/helper"
	"github.com/QuantumNous/new-api/service"
	"github.com/QuantumNous/new-api/setting/config"
	"github.com/QuantumNous/new-api/setting/operation_setting"
	"github.com/QuantumNous/new-api/setting/ratio_setting"
	"github.com/gin-gonic/gin"
	"github.com/stretchr/testify/assert"
	"github.com/stretchr/testify/require"
)

const (
	imageJobModel  = "gpt-image-test"
	imageJobPrompt = "a neutral test scene of a quiet harbor"
)

// imageJobGateway wires the real /api/images routes (session auth replaced by
// an X-Test-User header) to the real private engine, a real OpenAI-type
// channel and a fake upstream, over the relay harness's database. Prices,
// wallet, consume log and refunds are the ordinary relay code.
type imageJobGateway struct {
	*relayHarness
	tb     *testing.T
	api    *gin.Engine
	userID int
	images [][]byte
}

func testImagePNG(t *testing.T, shade uint8) []byte {
	t.Helper()
	img := image.NewRGBA(image.Rect(0, 0, 40, 30))
	for x := range 40 {
		for y := range 30 {
			img.Set(x, y, color.RGBA{R: shade, G: uint8(x * 6), B: uint8(y * 8), A: 255})
		}
	}
	var buf bytes.Buffer
	require.NoError(t, png.Encode(&buf, img))
	return buf.Bytes()
}

func newImageJobGateway(t *testing.T, walletQuota int) *imageJobGateway {
	t.Helper()
	h := newRelayHarness(t)
	require.NoError(t, model.DB.AutoMigrate(&model.UserImage{}, &model.ImageLink{}, &model.ImageCanvas{}, &model.ImageCanvasItem{},
		&model.ImageCanvasState{}, &model.ImageJob{}, &model.ImageGenerationTemplate{}))

	setting := operation_setting.GetImageStudioSetting()
	previousSetting, previousPrices := *setting, ratio_setting.ModelPrice2JSONString()
	common.OptionMapRWMutex.Lock()
	previousOptions, hadOptions := common.OptionMap, common.OptionMap != nil
	common.OptionMap = map[string]string{"HeaderNavModules": `{"images":{"enabled":true,"requireAuth":false}}`}
	common.OptionMapRWMutex.Unlock()
	require.NoError(t, ratio_setting.UpdateModelPriceByJSONString(`{"`+imageJobModel+`":0.04}`))
	*setting = operation_setting.ImageStudioSetting{
		Models: []operation_setting.ImageStudioModel{
			{Model: imageJobModel, Sizes: []string{"1024x1024", "auto"}, Qualities: []string{"high", "auto"}, MaxN: 4, SupportsEdit: true},
			{Model: "text-only-image", Sizes: []string{"1024x1024"}, Qualities: []string{"auto"}, MaxN: 1},
		},
		MaxPromptChars: 200, MaxUploadBytes: 1 << 20, MaxImagesPerUser: 100, MaxRunningJobsPerUser: 2, JobsPerMinutePerUser: 50,
		JobTimeoutSeconds: 60, StorageDriver: operation_setting.ImageStudioStorageLocal, LocalDir: t.TempDir(),
		Group: "default",
	}
	t.Cleanup(func() {
		*setting = previousSetting
		require.NoError(t, ratio_setting.UpdateModelPriceByJSONString(previousPrices))
		common.OptionMapRWMutex.Lock()
		if hadOptions {
			common.OptionMap = previousOptions
		} else {
			common.OptionMap = nil
		}
		common.OptionMapRWMutex.Unlock()
	})

	user := model.User{Username: "image-job-user", AffCode: "imgjob01", Status: common.UserStatusEnabled, Group: "default", Quota: walletQuota}
	require.NoError(t, model.DB.Create(&user).Error)
	channel := h.newChannel(constant.ChannelTypeOpenAI, "sk-upstream-secret")
	channel.Models = imageJobModel + ",text-only-image"
	h.install(t, channel)

	g := &imageJobGateway{relayHarness: h, tb: t, userID: user.Id, images: [][]byte{testImagePNG(t, 20), testImagePNG(t, 220), testImagePNG(t, 120), testImagePNG(t, 70)}}
	h.upstream.respond = g.imageReply
	engine := gin.New()
	registerImageStudioRoutes(engine.Group("/api"), func(c *gin.Context) {
		id, _ := strconv.Atoi(c.GetHeader("X-Test-User"))
		if id <= 0 {
			c.AbortWithStatus(http.StatusUnauthorized)
			return
		}
		c.Set("id", id)
		c.Next()
	})
	g.api = engine
	return g
}

// imageReply answers an image request with as many b64 images as the body asks for.
func (g *imageJobGateway) imageReply(w http.ResponseWriter, _ int, request capturedRequest) {
	n := 1
	if _, params, err := mime.ParseMediaType(request.Header.Get("Content-Type")); err == nil && params["boundary"] != "" {
		reader := multipart.NewReader(strings.NewReader(request.Body), params["boundary"])
		for part, err := reader.NextPart(); err == nil; part, err = reader.NextPart() {
			if part.FormName() == "n" {
				value, _ := io.ReadAll(part)
				n, _ = strconv.Atoi(string(value))
			}
		}
	} else {
		var body struct{ N int }
		if common.UnmarshalJsonStr(request.Body, &body) == nil && body.N > 0 {
			n = body.N
		}
	}
	entries := make([]string, 0, n)
	for i := range n {
		entries = append(entries, `{"b64_json":"`+base64.StdEncoding.EncodeToString(g.images[i%len(g.images)])+`"}`)
	}
	w.Header().Set("Content-Type", "application/json")
	_, _ = io.WriteString(w, `{"created":1730000000,"data":[`+strings.Join(entries, ",")+`]}`)
}

func (g *imageJobGateway) call(user int, method, target string, body any) (*httptest.ResponseRecorder, map[string]any) {
	g.tb.Helper()
	var reader io.Reader
	if body != nil {
		encoded, err := common.Marshal(body)
		require.NoError(g.tb, err)
		reader = bytes.NewReader(encoded)
	}
	request := httptest.NewRequest(method, target, reader)
	request.Header.Set("Content-Type", "application/json")
	if user > 0 {
		request.Header.Set("X-Test-User", strconv.Itoa(user))
	}
	recorder := httptest.NewRecorder()
	g.api.ServeHTTP(recorder, request)
	var parsed map[string]any
	_ = common.Unmarshal(recorder.Body.Bytes(), &parsed)
	return recorder, parsed
}

func jobBody(key string, overrides map[string]any) map[string]any {
	body := map[string]any{
		"idempotency_key": key, "prompt": imageJobPrompt, "model": imageJobModel, "size": "1024x1024", "quality": "high", "n": 1,
	}
	for k, v := range overrides {
		body[k] = v
	}
	return body
}

func jobData(parsed map[string]any) map[string]any {
	data, _ := parsed["data"].(map[string]any)
	return data
}

// submit creates a job and returns its id.
func (g *imageJobGateway) submit(user int, body map[string]any) string {
	recorder, parsed := g.call(user, http.MethodPost, "/api/images/jobs", body)
	require.Equal(g.tb, http.StatusAccepted, recorder.Code, recorder.Body.String())
	id, _ := jobData(parsed)["public_id"].(string)
	require.NotEmpty(g.tb, id)
	return id
}

// settle waits for a job to reach a final state and for the relay's own
// background work (refunds) to finish, then returns the job as the owner sees it.
func (g *imageJobGateway) settle(user int, id string) map[string]any {
	g.tb.Helper()
	deadline := time.Now().Add(15 * time.Second)
	for {
		_, parsed := g.call(user, http.MethodGet, "/api/images/jobs/"+id, nil)
		job := jobData(parsed)
		switch job["status"] {
		case model.ImageJobSucceeded, model.ImageJobFailed, model.ImageJobCanceled:
			g.waitIdle(g.tb)
			return job
		}
		require.True(g.tb, time.Now().Before(deadline), "job did not finish: %v", job["status"])
		time.Sleep(10 * time.Millisecond)
	}
}

func (g *imageJobGateway) wallet() int {
	var user model.User
	require.NoError(g.tb, model.DB.First(&user, g.userID).Error)
	return user.Quota
}

func (g *imageJobGateway) consumeLogs() []model.Log {
	var logs []model.Log
	require.NoError(g.tb, model.LOG_DB.Where("user_id = ? AND type = ?", g.userID, model.LogTypeConsume).Order("id ASC").Find(&logs).Error)
	return logs
}

// A job is billed exactly like an API call: the wallet, the consume log and the
// job agree, the temporary token is the studio's own, nothing in the log holds
// the prompt, and the upstream gets a request with no response_format.
func TestImageJobIsBilledLikeAnAPICall(t *testing.T) {
	g := newImageJobGateway(t, 1_000_000) // below the trust threshold: real pre-consume
	before := g.wallet()

	id := g.submit(g.userID, jobBody("key-bill-0001", map[string]any{"n": 2}))
	job := g.settle(g.userID, id)
	require.Equal(t, model.ImageJobSucceeded, job["status"], job["failure_reason"])

	logs := g.consumeLogs()
	require.Len(t, logs, 1)
	logRow := logs[0]
	spent := before - g.wallet()
	assert.Positive(t, spent)
	assert.Equal(t, spent, logRow.Quota, "the wallet pays exactly what the consume log records")
	assert.EqualValues(t, spent, job["quota"], "the job reports the logged quota")
	assert.Equal(t, 0, logRow.TokenId)
	assert.Equal(t, "image-studio-default", logRow.TokenName)
	assert.Equal(t, "default", logRow.Group)
	assert.Equal(t, imageJobModel, logRow.ModelName)
	assert.NotContains(t, logRow.Content+logRow.Other, imageJobPrompt)

	results, _ := job["result_refs"].([]any)
	require.Len(t, results, 2)
	images, err := model.GetUserImagesByRefs(g.userID, []string{results[0].(string), results[1].(string)})
	require.NoError(t, err)
	require.Len(t, images, 2)
	assert.Equal(t, logRow.RequestId, images[0].RequestId, "images carry the request id of the consume log")
	assert.Equal(t, spent, *images[0].Quota+*images[1].Quota, "per-image shares add up to the charge")

	requests := g.upstream.captured()
	require.Len(t, requests, 1)
	assert.Equal(t, "/v1/images/generations", requests[0].URL)
	assert.Equal(t, "Bearer sk-upstream-secret", requests[0].Header.Get("Authorization"))
	assert.NotContains(t, requests[0].Body, "response_format")
	assert.Contains(t, requests[0].Body, `"n":2`)
}

// Closing the page must not cancel the upstream call or lose the result: the
// background request has its own context.
func TestImageJobSurvivesTheBrowserLeaving(t *testing.T) {
	g := newImageJobGateway(t, 1_000_000)
	release := make(chan struct{})
	g.upstream.respond = func(w http.ResponseWriter, attempt int, request capturedRequest) {
		<-release
		g.imageReply(w, attempt, request)
	}
	browser, cancel := context.WithCancel(context.Background())
	body, err := common.Marshal(jobBody("key-leave-001", nil))
	require.NoError(t, err)
	request := httptest.NewRequest(http.MethodPost, "/api/images/jobs", bytes.NewReader(body)).WithContext(browser)
	request.Header.Set("Content-Type", "application/json")
	request.Header.Set("X-Test-User", strconv.Itoa(g.userID))
	recorder := httptest.NewRecorder()
	g.api.ServeHTTP(recorder, request)
	require.Equal(t, http.StatusAccepted, recorder.Code, recorder.Body.String())
	var parsed map[string]any
	require.NoError(t, common.Unmarshal(recorder.Body.Bytes(), &parsed))
	cancel() // the browser is gone while the upstream is still working
	time.Sleep(50 * time.Millisecond)
	close(release)

	job := g.settle(g.userID, jobData(parsed)["public_id"].(string))
	assert.Equal(t, model.ImageJobSucceeded, job["status"], job["failure_reason"])
	assert.Len(t, g.consumeLogs(), 1)
}

func TestImageJobEditSendsMultipartAndLinksTheResult(t *testing.T) {
	g := newImageJobGateway(t, 1_000_000)
	source, _, err := service.SaveUserImage(t.Context(), service.SaveUserImageInput{UserID: g.userID, Kind: model.ImageKindUpload, Data: g.images[2]})
	require.NoError(t, err)
	canvas, err := model.GetActiveImageCanvas(g.userID)
	require.NoError(t, err)
	before := g.wallet()

	id := g.submit(g.userID, jobBody("key-edit-0001", map[string]any{"source_ref": source.PublicId}))
	job := g.settle(g.userID, id)
	require.Equal(t, model.ImageJobSucceeded, job["status"], job["failure_reason"])
	assert.Equal(t, "edit", job["kind"])
	assert.Equal(t, canvas.Id, job["canvas_id"])

	requests := g.upstream.captured()
	require.Len(t, requests, 1)
	assert.Equal(t, "/v1/images/edits", requests[0].URL)
	_, params, err := mime.ParseMediaType(requests[0].Header.Get("Content-Type"))
	require.NoError(t, err)
	parts := map[string][]byte{}
	reader := multipart.NewReader(strings.NewReader(requests[0].Body), params["boundary"])
	for part, err := reader.NextPart(); err == nil; part, err = reader.NextPart() {
		parts[part.FormName()], _ = io.ReadAll(part)
	}
	assert.Equal(t, imageJobPrompt, string(parts["prompt"]))
	assert.Equal(t, g.images[2], parts["image"], "the stored source bytes are what the upstream receives")
	assert.NotContains(t, parts, "response_format")

	logs := g.consumeLogs()
	require.Len(t, logs, 1)
	assert.Equal(t, before-g.wallet(), logs[0].Quota)
	results, _ := job["result_refs"].([]any)
	require.Len(t, results, 1)
	links, err := model.GetImageLinks(g.userID, []string{results[0].(string)})
	require.NoError(t, err)
	assert.Equal(t, []model.ImageLinkPair{{FromRef: source.PublicId, ToRef: results[0].(string)}}, links)
	full, err := model.GetImageCanvas(g.userID, canvas.Id)
	require.NoError(t, err)
	assert.Len(t, full.Items, 2, "the source and the result are on the canvas")
}

func TestImageJobFailuresDoNotChargeOrLeakText(t *testing.T) {
	for name, tc := range map[string]struct {
		upstream func(w http.ResponseWriter)
		wallet   int
		reason   string
		reaches  bool
		charged  bool
	}{
		"content policy": {
			upstream: func(w http.ResponseWriter) {
				w.Header().Set("Content-Type", "application/json")
				w.WriteHeader(http.StatusBadRequest)
				_, _ = io.WriteString(w, `{"error":{"message":"your request about `+imageJobPrompt+` was rejected","type":"image_generation_user_error","code":"moderation_blocked"}}`)
			},
			wallet: 1_000_000, reason: model.ImageFailureContentPolicy, reaches: true,
		},
		"upstream error": {
			upstream: func(w http.ResponseWriter) {
				w.WriteHeader(http.StatusInternalServerError)
				_, _ = io.WriteString(w, `{"error":{"message":"boom `+imageJobPrompt+`"}}`)
			},
			wallet: 1_000_000, reason: model.ImageFailureUpstream, reaches: true,
		},
		"no credit": {wallet: 0, reason: model.ImageFailureQuota},
	} {
		t.Run(name, func(t *testing.T) {
			g := newImageJobGateway(t, tc.wallet)
			if tc.upstream != nil {
				g.upstream.respond = func(w http.ResponseWriter, _ int, _ capturedRequest) { tc.upstream(w) }
			}
			id := g.submit(g.userID, jobBody("key-fail-0001", nil))
			job := g.settle(g.userID, id)
			assert.Equal(t, model.ImageJobFailed, job["status"])
			assert.Equal(t, tc.reason, job["failure_reason"])
			assert.Nil(t, job["quota"])
			assert.Equal(t, tc.wallet, g.wallet(), "a failed request leaves the wallet unchanged")
			assert.Empty(t, g.consumeLogs())
			assert.Equal(t, tc.reaches, len(g.upstream.captured()) > 0, "an unfunded request never reaches the upstream")
			encoded, err := common.Marshal(job)
			require.NoError(t, err)
			assert.NotContains(t, string(encoded), "rejected")
			assert.NotContains(t, string(encoded), "boom")
		})
	}
}

// When the upstream answers 200 without usable images the request is billed (the
// relay charges the reserved quantity), and the job says so with its request id.
func TestImageJobBilledButUnusableKeepsTheCharge(t *testing.T) {
	g := newImageJobGateway(t, 1_000_000)
	g.upstream.respond = func(w http.ResponseWriter, _ int, _ capturedRequest) {
		w.Header().Set("Content-Type", "application/json")
		_, _ = io.WriteString(w, `{"created":1,"data":[{"b64_json":"`+base64.StdEncoding.EncodeToString([]byte("not an image"))+`"}]}`)
	}
	before := g.wallet()
	job := g.settle(g.userID, g.submit(g.userID, jobBody("key-bad-00001", nil)))
	assert.Equal(t, model.ImageFailureInvalidResponse, job["failure_reason"])
	logs := g.consumeLogs()
	require.Len(t, logs, 1)
	assert.EqualValues(t, logs[0].Quota, job["quota"])
	assert.Equal(t, before-g.wallet(), logs[0].Quota)
	stored, err := model.GetImageJob(g.userID, job["public_id"].(string))
	require.NoError(t, err)
	assert.Equal(t, logs[0].RequestId, stored.RequestId)
}

func TestImageJobRequestRules(t *testing.T) {
	g := newImageJobGateway(t, 1_000_000)
	other := g.userID + 100

	invalid := map[string]map[string]any{
		"unknown model":         {"model": "no-such-model"},
		"model not in settings": {"model": "gpt-4o-mini"},
		"size not offered":      {"size": "512x512"},
		"quality not offered":   {"quality": "low"},
		"n above the model max": {"model": "text-only-image", "quality": "auto", "n": 2},
		"n zero":                {"n": 0},
		"negative n":            {"n": -1},
		"empty prompt":          {"prompt": "   "},
		"prompt too long":       {"prompt": strings.Repeat("字", 201)},
		"model has no edit":     {"model": "text-only-image", "quality": "auto", "source_ref": "tpl_1"},
		"bad idempotency key":   {"idempotency_key": "short"},
		"source ref malformed":  {"source_ref": "img_UPPERCASE0000000000"},
		"bad canvas id":         {"canvas_id": "cnv_nope"},
	}
	for name, overrides := range invalid {
		t.Run(name, func(t *testing.T) {
			recorder, parsed := g.call(g.userID, http.MethodPost, "/api/images/jobs", jobBody("key-rule-0001", overrides))
			assert.Equal(t, http.StatusUnprocessableEntity, recorder.Code, recorder.Body.String())
			assert.Equal(t, "IMAGE_INVALID", parsed["code"])
		})
	}
	assert.Empty(t, g.upstream.captured())

	t.Run("unknown source is not found", func(t *testing.T) {
		recorder, parsed := g.call(g.userID, http.MethodPost, "/api/images/jobs", jobBody("key-rule-0002", map[string]any{"source_ref": "img_aaaaaaaaaaaaaaaaaaaa"}))
		assert.Equal(t, http.StatusNotFound, recorder.Code)
		assert.Equal(t, "IMAGE_NOT_FOUND", parsed["code"])
	})
	t.Run("template with an unreadable picture", func(t *testing.T) {
		template := model.ImageGenerationTemplate{Title: "t", Prompt: "p", ImageUrl: "http://insecure.example/a.png", Visible: true}
		require.NoError(t, model.DB.Create(&template).Error)
		recorder, parsed := g.call(g.userID, http.MethodPost, "/api/images/jobs", jobBody("key-rule-0003", map[string]any{"source_ref": model.TemplateRef(template.Id)}))
		assert.Equal(t, http.StatusUnprocessableEntity, recorder.Code)
		assert.Equal(t, "IMAGE_SOURCE_UNSUPPORTED", parsed["code"])
	})
	t.Run("unusable storage is refused before anything is billed", func(t *testing.T) {
		setting := operation_setting.GetImageStudioSetting()
		setting.StorageDriver, setting.S3Bucket = operation_setting.ImageStudioStorageS3, ""
		defer func() { setting.StorageDriver = operation_setting.ImageStudioStorageLocal }()
		recorder, parsed := g.call(g.userID, http.MethodPost, "/api/images/jobs", jobBody("key-rule-0005", nil))
		assert.Equal(t, http.StatusServiceUnavailable, recorder.Code, recorder.Body.String())
		assert.Equal(t, "IMAGE_STORAGE_UNAVAILABLE", parsed["code"])
		assert.Empty(t, g.upstream.captured())
	})
	t.Run("sessions are required", func(t *testing.T) {
		recorder, _ := g.call(0, http.MethodPost, "/api/images/jobs", jobBody("key-rule-0004", nil))
		assert.Equal(t, http.StatusUnauthorized, recorder.Code)
	})
	t.Run("module switched off", func(t *testing.T) {
		common.OptionMapRWMutex.Lock()
		common.OptionMap["HeaderNavModules"] = `{"images":{"enabled":false}}`
		common.OptionMapRWMutex.Unlock()
		defer func() {
			common.OptionMapRWMutex.Lock()
			common.OptionMap["HeaderNavModules"] = `{"images":{"enabled":true}}`
			common.OptionMapRWMutex.Unlock()
		}()
		recorder, parsed := g.call(g.userID, http.MethodPost, "/api/images/jobs", jobBody("key-rule-0005", nil))
		assert.Equal(t, http.StatusForbidden, recorder.Code)
		assert.Equal(t, "IMAGE_MODULE_DISABLED", parsed["code"])
	})

	t.Run("a repeated key returns the same job and runs once", func(t *testing.T) {
		g.upstream.reset()
		first := g.submit(g.userID, jobBody("key-idem-0001", nil))
		recorder, parsed := g.call(g.userID, http.MethodPost, "/api/images/jobs", jobBody("key-idem-0001", nil))
		assert.Equal(t, http.StatusOK, recorder.Code)
		assert.Equal(t, first, jobData(parsed)["public_id"])
		g.settle(g.userID, first)
		assert.Len(t, g.upstream.captured(), 1)
		assert.Len(t, g.consumeLogs(), 1)
		recorder, parsed = g.call(g.userID, http.MethodPost, "/api/images/jobs", jobBody("key-idem-0001", map[string]any{"prompt": "a different neutral scene"}))
		assert.Equal(t, http.StatusUnprocessableEntity, recorder.Code)
		assert.Equal(t, "IMAGE_INVALID", parsed["code"])
	})

	t.Run("jobs belong to their owner", func(t *testing.T) {
		id := g.submit(g.userID, jobBody("key-own-00001", nil))
		g.settle(g.userID, id)
		for _, target := range []struct{ method, path string }{
			{http.MethodGet, "/api/images/jobs/" + id},
			{http.MethodPost, "/api/images/jobs/" + id + "/cancel"},
			{http.MethodGet, "/api/images/jobs/job_aaaaaaaaaaaaaaaaaaaa"},
		} {
			recorder, parsed := g.call(other, target.method, target.path, nil)
			assert.Equal(t, http.StatusNotFound, recorder.Code, target.path)
			assert.Equal(t, "IMAGE_NOT_FOUND", parsed["code"])
		}
		// The prompt is shown by the single-job read to the owner only, never by the list.
		_, parsed := g.call(g.userID, http.MethodGet, "/api/images/jobs/"+id, nil)
		assert.Equal(t, imageJobPrompt, jobData(parsed)["prompt"])
		listRecorder, listParsed := g.call(g.userID, http.MethodGet, "/api/images/jobs?active=1", nil)
		require.Equal(t, http.StatusOK, listRecorder.Code)
		assert.NotContains(t, listRecorder.Body.String(), imageJobPrompt)
		items, _ := jobData(listParsed)["items"].([]any)
		assert.NotEmpty(t, items)
		recorder, _ := g.call(g.userID, http.MethodGet, "/api/images/jobs", nil)
		assert.Equal(t, http.StatusUnprocessableEntity, recorder.Code)
	})
}

func TestImageJobConcurrencyAndCancelRules(t *testing.T) {
	g := newImageJobGateway(t, 5_000_000)
	release := make(chan struct{})
	var once sync.Once
	g.upstream.respond = func(w http.ResponseWriter, attempt int, request capturedRequest) {
		<-release
		g.imageReply(w, attempt, request)
	}
	t.Cleanup(func() { once.Do(func() { close(release) }) })

	first := g.submit(g.userID, jobBody("key-conc-0001", nil))
	g.submit(g.userID, jobBody("key-conc-0002", nil))

	// Two jobs are in flight: a third is refused with a wait hint, not queued.
	recorder, parsed := g.call(g.userID, http.MethodPost, "/api/images/jobs", jobBody("key-conc-0003", nil))
	assert.Equal(t, http.StatusTooManyRequests, recorder.Code)
	assert.Equal(t, "IMAGE_BUSY", parsed["code"])
	assert.NotEmpty(t, recorder.Header().Get("Retry-After"))

	// Another user is not affected by this user's jobs.
	secondUser := model.User{Username: "second-image-user", AffCode: "imgjob02", Status: common.UserStatusEnabled, Group: "default", Quota: 1_000_000}
	require.NoError(t, model.DB.Create(&secondUser).Error)
	_ = g.submit(secondUser.Id, jobBody("key-conc-0001", nil))

	// Once the upstream request is out the job cannot be canceled.
	require.Eventually(t, func() bool {
		_, parsed := g.call(g.userID, http.MethodGet, "/api/images/jobs/"+first, nil)
		return jobData(parsed)["status"] == model.ImageJobRunning
	}, 5*time.Second, 10*time.Millisecond)
	recorder, parsed = g.call(g.userID, http.MethodPost, "/api/images/jobs/"+first+"/cancel", nil)
	assert.Equal(t, http.StatusConflict, recorder.Code)
	assert.Equal(t, "IMAGE_ALREADY_RUNNING", parsed["code"])

	once.Do(func() { close(release) })
	assert.Equal(t, model.ImageJobSucceeded, g.settle(g.userID, first)["status"])
	service.WaitImageStudioJobs(t.Context())
}

func TestImageJobRateAndCapacityLimits(t *testing.T) {
	g := newImageJobGateway(t, 5_000_000)
	setting := operation_setting.GetImageStudioSetting()

	setting.JobsPerMinutePerUser = 2
	g.settle(g.userID, g.submit(g.userID, jobBody("key-rate-0001", nil)))
	g.settle(g.userID, g.submit(g.userID, jobBody("key-rate-0002", nil)))
	recorder, parsed := g.call(g.userID, http.MethodPost, "/api/images/jobs", jobBody("key-rate-0003", nil))
	assert.Equal(t, http.StatusTooManyRequests, recorder.Code)
	assert.Equal(t, "IMAGE_BUSY", parsed["code"])

	setting.JobsPerMinutePerUser = 50
	setting.MaxImagesPerUser = 3 // two stored images plus the new request would exceed it
	recorder, parsed = g.call(g.userID, http.MethodPost, "/api/images/jobs", jobBody("key-rate-0004", map[string]any{"n": 2}))
	assert.Equal(t, http.StatusUnprocessableEntity, recorder.Code)
	assert.Equal(t, "IMAGE_LIMIT", parsed["code"])
	g.settle(g.userID, g.submit(g.userID, jobBody("key-rate-0005", nil)))
}

// The private engine is the public image chain with TokenAuth swapped for the
// studio's own authentication; nothing else may differ.
func TestPrivateImageEngineSharesTheProductionChain(t *testing.T) {
	handlerName := func(h gin.HandlerFunc) string { return runtime.FuncForPC(reflect.ValueOf(h).Pointer()).Name() }
	for _, operation := range []string{"generate", "edit"} {
		production, err := taskPluginProtocolHandlers("openai_image", operation)
		require.NoError(t, err)
		private := openAIImageProtocolHandlers(middleware.ImageStudioInternalAuth())
		require.Len(t, private, len(production))
		for i := range production {
			if i == 2 {
				assert.Contains(t, handlerName(production[i]), "TokenAuth")
				assert.Contains(t, handlerName(private[i]), "ImageStudioInternalAuth")
				continue
			}
			assert.Equal(t, handlerName(production[i]), handlerName(private[i]), "handler %d", i)
		}
	}
	routes := []string{}
	for _, route := range newImageStudioEngine().Routes() {
		routes = append(routes, route.Method+" "+route.Path)
	}
	assert.ElementsMatch(t, []string{"POST /v1/images/generations", "POST /v1/images/edits"}, routes)
}

// The engine has no network entry point, and its only way in is a caller put on
// the context by the studio: without one, or for a user who may not use the
// group, nothing is relayed.
func TestPrivateImageEngineRefusesUnknownCallers(t *testing.T) {
	g := newImageJobGateway(t, 1_000_000)
	body := []byte(`{"model":"` + imageJobModel + `","prompt":"a neutral test scene","n":1}`)
	serve := func(ctx context.Context) *httptest.ResponseRecorder {
		engine := newImageStudioEngine()
		request := httptest.NewRequest(http.MethodPost, "/v1/images/generations", bytes.NewReader(body)).WithContext(ctx)
		request.Header.Set("Content-Type", "application/json")
		request.Header.Set("Authorization", "Bearer "+relayTestToken) // a real API key does not authenticate here
		request.Header.Set("X-Test-User", strconv.Itoa(g.userID))
		recorder := httptest.NewRecorder()
		engine.ServeHTTP(recorder, request)
		return recorder
	}
	assert.Equal(t, http.StatusUnauthorized, serve(context.Background()).Code)
	forged := context.WithValue(context.Background(), "image_studio_caller", middleware.ImageStudioCaller{UserID: g.userID})
	assert.Equal(t, http.StatusUnauthorized, serve(forged).Code, "a look-alike context key is not a caller")
	foreignGroup := middleware.WithImageStudioCaller(context.Background(), middleware.ImageStudioCaller{UserID: g.userID, Group: "not-a-group"})
	assert.Equal(t, http.StatusForbidden, serve(foreignGroup).Code)
	assert.Empty(t, g.upstream.captured())

	require.NoError(t, model.DB.Model(&model.User{}).Where("id = ?", g.userID).Update("status", common.UserStatusDisabled).Error)
	disabled := middleware.WithImageStudioCaller(context.Background(), middleware.ImageStudioCaller{UserID: g.userID})
	assert.Equal(t, http.StatusForbidden, serve(disabled).Code)
	assert.Empty(t, g.upstream.captured())
}

// A model the relay cannot price is refused when the job is created: 422
// IMAGE_MODEL_UNPRICED, no job row, nothing billed. A price by billing
// expression or self-use mode counts as priced, because the check composes the
// relay's own lookups.
func TestImageJobRefusesAnUnpricedModelUpFront(t *testing.T) {
	g := newImageJobGateway(t, 1_000_000)
	unpriced := map[string]any{"model": "text-only-image", "quality": "auto"}
	jobRows := func() int64 {
		var count int64
		require.NoError(t, model.DB.Model(&model.ImageJob{}).Count(&count).Error)
		return count
	}

	recorder, parsed := g.call(g.userID, http.MethodPost, "/api/images/jobs", jobBody("key-price-0001", unpriced))
	assert.Equal(t, http.StatusUnprocessableEntity, recorder.Code, recorder.Body.String())
	assert.Equal(t, "IMAGE_MODEL_UNPRICED", parsed["code"])
	assert.Zero(t, jobRows())
	assert.Empty(t, g.upstream.captured())
	assert.Equal(t, 1_000_000, g.wallet())
	assert.Equal(t, []string{"text-only-image"}, service.UnpricedImageStudioModels())

	t.Run("billing expression prices it", func(t *testing.T) {
		saved := map[string]string{}
		require.NoError(t, config.GlobalConfig.SaveToDB(func(key, value string) error { saved[key] = value; return nil }))
		t.Cleanup(func() { require.NoError(t, config.GlobalConfig.LoadFromDB(saved)) })
		require.NoError(t, config.GlobalConfig.LoadFromDB(map[string]string{
			"billing_setting.billing_mode": `{"text-only-image":"tiered_expr"}`,
			"billing_setting.billing_expr": `{"text-only-image":"tier(\"base\", p * 2)"}`,
		}))
		recorder, _ := g.call(g.userID, http.MethodPost, "/api/images/jobs", jobBody("key-price-0002", unpriced))
		assert.Equal(t, http.StatusAccepted, recorder.Code, recorder.Body.String())
		assert.Empty(t, service.UnpricedImageStudioModels())
		g.waitIdle(t)
	})

	t.Run("self-use mode accepts it", func(t *testing.T) {
		original := operation_setting.SelfUseModeEnabled
		operation_setting.SelfUseModeEnabled = true
		t.Cleanup(func() { operation_setting.SelfUseModeEnabled = original })
		recorder, _ := g.call(g.userID, http.MethodPost, "/api/images/jobs", jobBody("key-price-0003", unpriced))
		assert.Equal(t, http.StatusAccepted, recorder.Code, recorder.Body.String())
		g.waitIdle(t)
	})
}

// If the price disappears after the job was accepted, the relay's own price
// error becomes the non-retryable reason model_unavailable, not upstream_error.
func TestImageJobPriceRemovedAfterSubmitIsModelUnavailable(t *testing.T) {
	g := newImageJobGateway(t, 1_000_000)
	service.SetImageStudioPriceCheck(nil) // the race: the price check passed, the relay's lookup fails
	t.Cleanup(func() { service.SetImageStudioPriceCheck(helper.ModelPriceConfigured) })

	id := g.submit(g.userID, jobBody("key-price-0004", map[string]any{"model": "text-only-image", "quality": "auto"}))
	job := g.settle(g.userID, id)
	assert.Equal(t, model.ImageJobFailed, job["status"])
	assert.Equal(t, model.ImageFailureModelUnavailable, job["failure_reason"])
	assert.Nil(t, job["quota"])
	assert.Empty(t, g.upstream.captured(), "an unpriced request never reaches the upstream")
	assert.Equal(t, 1_000_000, g.wallet())
}

// The admin binds one group for Images and it is the authority: the job runs
// in it (its channels, its ratio, its log row) although the user's own group
// cannot use it, and a group sent by the browser is ignored.
func TestImageJobRunsInTheBoundGroupWhateverTheUserGroupIs(t *testing.T) {
	g := newImageJobGateway(t, 5_000_000)
	const bound = "svip"
	require.False(t, service.GroupInUserUsableGroups("default", bound), "precondition: the user's group cannot use the bound group")
	previousRatios := ratio_setting.GroupRatio2JSONString()
	require.NoError(t, ratio_setting.UpdateGroupRatioByJSONString(`{"default":1,"vip":1,"svip":2}`))
	t.Cleanup(func() { require.NoError(t, ratio_setting.UpdateGroupRatioByJSONString(previousRatios)) })
	channel := g.newChannel(constant.ChannelTypeOpenAI, "sk-upstream-secret")
	channel.Models, channel.Group = imageJobModel+",text-only-image", bound
	g.install(t, channel) // the only channel serves the bound group; "default" has none
	operation_setting.GetImageStudioSetting().Group = bound

	id := g.submit(g.userID, jobBody("key-group-0001", map[string]any{"group": "default"})) // the browser's group is ignored
	job := g.settle(g.userID, id)
	require.Equal(t, model.ImageJobSucceeded, job["status"], job["failure_reason"])
	logs := g.consumeLogs()
	require.Len(t, logs, 1)
	assert.Equal(t, bound, logs[0].Group)
	assert.Equal(t, "image-studio-"+bound, logs[0].TokenName)
	assert.EqualValues(t, int(0.04*2*common.QuotaPerUnit), logs[0].Quota, "the bound group's ratio prices the request")
	stored, err := model.GetImageJob(g.userID, id)
	require.NoError(t, err)
	assert.Equal(t, bound, stored.UsingGroup)
	assert.Len(t, g.upstream.captured(), 1)
}

// No bound group (or one that no longer exists) blocks every new job with a
// machine-readable code, and nothing is created, billed or sent upstream.
func TestImageJobIsRefusedWhileNoGroupIsBound(t *testing.T) {
	g := newImageJobGateway(t, 1_000_000)
	setting := operation_setting.GetImageStudioSetting()
	for name, group := range map[string]string{"empty": "", "unknown group": "deleted-group", "auto": "auto"} {
		t.Run(name, func(t *testing.T) {
			setting.Group = group
			recorder, parsed := g.call(g.userID, http.MethodPost, "/api/images/jobs", jobBody("key-nogroup-001", map[string]any{"group": "default"}))
			assert.Equal(t, http.StatusUnprocessableEntity, recorder.Code, recorder.Body.String())
			assert.Equal(t, "IMAGE_GROUP_NOT_CONFIGURED", parsed["code"])
			var rows int64
			require.NoError(t, model.DB.Model(&model.ImageJob{}).Count(&rows).Error)
			assert.Zero(t, rows)
			assert.Empty(t, g.upstream.captured())
			assert.Equal(t, 1_000_000, g.wallet())
		})
	}
}

// A model the bound group has no channel for is not offered, even when the
// user's own group has one.
func TestImageJobModelMustBeEnabledInTheBoundGroup(t *testing.T) {
	g := newImageJobGateway(t, 1_000_000)
	operation_setting.GetImageStudioSetting().Group = "vip" // the channel serves "default" only
	recorder, parsed := g.call(g.userID, http.MethodPost, "/api/images/jobs", jobBody("key-model-0001", nil))
	assert.Equal(t, http.StatusUnprocessableEntity, recorder.Code, recorder.Body.String())
	assert.Equal(t, "IMAGE_INVALID", parsed["code"])
	assert.Empty(t, g.upstream.captured())
}

// The studio config tells the page whether generation is set up, offers only
// the models the bound group serves, and carries the group's ratio for the cost
// estimate. It never names the group.
func TestImageStudioConfigDescribesTheBoundGroup(t *testing.T) {
	newImageJobGateway(t, 1_000_000)
	engine := gin.New()
	engine.GET("/api/images/config", controller.GetImageStudioConfig)
	read := func() (string, map[string]any) {
		recorder := httptest.NewRecorder()
		engine.ServeHTTP(recorder, httptest.NewRequest(http.MethodGet, "/api/images/config", nil))
		require.Equal(t, http.StatusOK, recorder.Code)
		var parsed map[string]any
		require.NoError(t, common.Unmarshal(recorder.Body.Bytes(), &parsed))
		return recorder.Body.String(), jobData(parsed)
	}
	modelNames := func(data map[string]any) []string {
		names := []string{}
		models, _ := data["models"].([]any)
		for _, entry := range models {
			names = append(names, entry.(map[string]any)["model"].(string))
		}
		return names
	}
	setting := operation_setting.GetImageStudioSetting()
	require.NoError(t, ratio_setting.UpdateGroupRatioByJSONString(`{"default":1.5,"vip":1,"svip":1}`))
	t.Cleanup(func() {
		require.NoError(t, ratio_setting.UpdateGroupRatioByJSONString(`{"default":1,"vip":1,"svip":1}`))
	})

	body, data := read() // bound to "default", which serves both configured models
	assert.Equal(t, true, data["generation_configured"])
	assert.Equal(t, 1.5, data["group_ratio"])
	assert.ElementsMatch(t, []string{imageJobModel, "text-only-image"}, modelNames(data))
	assert.NotContains(t, body, `"default"`, "the group's name is not exposed")

	setting.Group = "vip" // serves neither model
	_, data = read()
	assert.Equal(t, true, data["generation_configured"])
	assert.Empty(t, modelNames(data))

	setting.Group = ""
	_, data = read()
	assert.Equal(t, false, data["generation_configured"])
	assert.Nil(t, data["group_ratio"])
	assert.ElementsMatch(t, []string{imageJobModel, "text-only-image"}, modelNames(data), "unbound: the list is shown as configured")
}
