package model

import (
	"errors"
	"regexp"

	"github.com/QuantumNous/new-api/common"

	"gorm.io/gorm"
)

// Image studio jobs: one generation or edit request made on the image page.
// The job row is the only server-side state of a running generation, so any
// node can answer a poll. The prompt lives here and in user_images only; it
// is never logged and never returned by list endpoints.

const (
	ImageJobQueued    = "queued"
	ImageJobRunning   = "running"
	ImageJobSucceeded = "succeeded"
	ImageJobFailed    = "failed"
	ImageJobCanceled  = "canceled"

	// Failure reasons are an enum, never upstream text. "interrupted" and
	// "storage_error" may follow a charge; the rest did not charge.
	ImageFailureContentPolicy     = "content_policy"
	ImageFailureQuota             = "quota_insufficient"
	ImageFailureUpstream          = "upstream_error"
	ImageFailureTimeout           = "timeout"
	ImageFailureStorage           = "storage_error"
	ImageFailureInterrupted       = "interrupted"
	ImageFailureInvalidResponse   = "invalid_response"
	ImageFailureSourceUnavailable = "source_unavailable"
	// ImageFailureModelUnavailable: the relay found no price for the model
	// (removed after submit); nothing was billed and a retry cannot help.
	ImageFailureModelUnavailable = "model_unavailable"

	// ImageJobRecentWindow is how long a finished job stays in the "active"
	// list so a reloaded page can show its result.
	ImageJobRecentWindow = 10 * 60
	// ImageJobListMax caps the active list.
	ImageJobListMax = 50
	// ImageJobRateWindow is the window of jobs_per_minute_per_user.
	ImageJobRateWindow = 60
	// ImageJobReapGrace is added to job_timeout_seconds before a queued job that
	// never started is declared interrupted.
	ImageJobReapGrace = 60
	// ImageJobRunningStale is how long a running job may go without a heartbeat
	// (sent every 10 seconds, whatever the job timeout) before its runner is
	// presumed gone. Waiting longer would keep the user's job slots blocked
	// after a crash or restart.
	ImageJobRunningStale = 60
	// ImageJobRetention is how long a finished job (and the prompt it holds)
	// is kept before the reaper deletes it. The images it made live on in the
	// library; only the job record goes.
	ImageJobRetention = 30 * 24 * 3600

	// SystemTaskTypeImageJobReap is the lease-guarded reaper of dead jobs.
	SystemTaskTypeImageJobReap = "image_job_reap"
)

var (
	imageIdempotencyKeyPattern = regexp.MustCompile(`^[A-Za-z0-9_-]{8,64}$`)

	ErrImageJobNotFound       = errors.New("image job not found")
	ErrImageJobIdempotency    = errors.New("idempotency key reused with different parameters")
	ErrImageJobTooManyRunning = errors.New("too many running image jobs")
	ErrImageJobRateLimited    = errors.New("too many image jobs per minute")
	ErrImageJobAlreadyRunning = errors.New("image job already running")
	ErrImageJobFinished       = errors.New("image job already finished")
)

// ImageJob is one generate / edit request.
type ImageJob struct {
	Id             int      `gorm:"primaryKey;autoIncrement;index:idx_image_jobs_user_created,priority:3"`
	PublicId       string   `gorm:"size:24;not null;uniqueIndex:uk_image_jobs_public_id"`
	UserId         int      `gorm:"not null;uniqueIndex:uk_image_jobs_user_idem,priority:1;index:idx_image_jobs_user_created,priority:1;index:idx_image_jobs_user_status,priority:1"`
	IdempotencyKey string   `gorm:"size:64;not null;uniqueIndex:uk_image_jobs_user_idem,priority:2"`
	Kind           string   `gorm:"size:16;not null"`
	Prompt         LongText `gorm:"not null"`
	Model          string   `gorm:"size:128;not null"`
	Size           string   `gorm:"size:16;not null"`
	Quality        string   `gorm:"size:16;not null"`
	N              int      `gorm:"not null"`
	// UsingGroup is the group the request is made with ("group" is reserved).
	UsingGroup string `gorm:"column:using_group;size:64;not null"`
	SourceRef  string `gorm:"size:24;not null"`
	// CanvasId is the internal id of the canvas that was active at submission
	// (0 = none). It is never returned.
	CanvasId      int    `gorm:"not null"`
	Status        string `gorm:"size:16;not null;index:idx_image_jobs_user_status,priority:2;index:idx_image_jobs_status_heartbeat,priority:1"`
	FailureReason string `gorm:"size:24;not null"`
	RequestId     string `gorm:"size:64;not null"`
	Quota         *int
	ResultRefs    string `gorm:"type:text"`
	NodeName      string `gorm:"size:128;not null"`
	HeartbeatAt   int64  `gorm:"not null;index:idx_image_jobs_status_heartbeat,priority:2"`
	CreatedAt     int64  `gorm:"not null;index:idx_image_jobs_user_created,priority:2"`
	StartedAt     int64  `gorm:"not null"`
	FinishedAt    int64  `gorm:"not null"`
}

func (ImageJob) TableName() string { return "image_jobs" }

// IsImageIdempotencyKey reports whether s is an acceptable idempotency key.
func IsImageIdempotencyKey(s string) bool { return imageIdempotencyKeyPattern.MatchString(s) }

// ResultRefList decodes ResultRefs.
func (j *ImageJob) ResultRefList() []string {
	refs := []string{}
	if j.ResultRefs == "" {
		return refs
	}
	if err := common.UnmarshalJsonStr(j.ResultRefs, &refs); err != nil || refs == nil {
		return []string{}
	}
	return refs
}

// ImageJobInput is a validated request to create a job.
type ImageJobInput struct {
	UserID         int
	IdempotencyKey string
	Kind           string
	Prompt         string
	Model          string
	Size           string
	Quality        string
	N              int
	UsingGroup     string
	SourceRef      string
	// CanvasPublicID names the canvas results go to; empty = the active canvas.
	CanvasPublicID string
	NodeName       string

	MaxRunning int
	PerMinute  int
	MaxImages  int
}

func (in ImageJobInput) sameRequestAs(job ImageJob) bool {
	return in.Kind == job.Kind && in.Prompt == string(job.Prompt) && in.Model == job.Model &&
		in.Size == job.Size && in.Quality == job.Quality && in.N == job.N &&
		in.UsingGroup == job.UsingGroup && in.SourceRef == job.SourceRef
}

// ImageJobRateError carries how long the caller should wait.
type ImageJobRateError struct {
	Err        error
	RetryAfter int64
}

func (e *ImageJobRateError) Error() string { return e.Err.Error() }
func (e *ImageJobRateError) Unwrap() error { return e.Err }

// CreateImageJob inserts a queued job under the user's lock, or returns the
// existing job of the same idempotency key (created == false). Every limit is
// checked inside the transaction, so concurrent submissions from several tabs
// or nodes cannot exceed it: running jobs, jobs in the last minute, and the
// per-user image capacity (images plus the images of jobs still in flight).
func CreateImageJob(in ImageJobInput) (job *ImageJob, created bool, err error) {
	publicID, err := NewImagePublicID("job_")
	if err != nil {
		return nil, false, err
	}
	err = DB.Transaction(func(tx *gorm.DB) error {
		state, err := lockImageStudioUser(tx, in.UserID)
		if err != nil {
			return err
		}
		now := common.GetTimestamp()

		var existing []ImageJob
		if err := tx.Where("user_id = ? AND idempotency_key = ?", in.UserID, in.IdempotencyKey).
			Limit(1).Find(&existing).Error; err != nil {
			return err
		}
		if len(existing) == 1 {
			if !in.sameRequestAs(existing[0]) {
				return ErrImageJobIdempotency
			}
			job = &existing[0]
			return nil
		}

		var active []ImageJob
		if err := tx.Select("id", "n", "created_at").
			Where("user_id = ? AND status IN ?", in.UserID, []string{ImageJobQueued, ImageJobRunning}).
			Find(&active).Error; err != nil {
			return err
		}
		if in.MaxRunning > 0 && len(active) >= in.MaxRunning {
			return &ImageJobRateError{Err: ErrImageJobTooManyRunning, RetryAfter: 5}
		}
		if in.PerMinute > 0 {
			var recent []int64
			if err := tx.Model(&ImageJob{}).
				Where("user_id = ? AND created_at > ?", in.UserID, now-ImageJobRateWindow).
				Order("created_at ASC").Limit(in.PerMinute).Pluck("created_at", &recent).Error; err != nil {
				return err
			}
			if len(recent) >= in.PerMinute {
				return &ImageJobRateError{Err: ErrImageJobRateLimited, RetryAfter: max(1, recent[0]+ImageJobRateWindow-now)}
			}
		}
		if in.MaxImages > 0 {
			var stored int64
			if err := tx.Model(&UserImage{}).Where("user_id = ?", in.UserID).Count(&stored).Error; err != nil {
				return err
			}
			inFlight := int64(0)
			for _, a := range active {
				inFlight += int64(a.N)
			}
			if stored+inFlight+int64(in.N) > int64(in.MaxImages) {
				return ErrImageLimitReached
			}
		}

		canvasID := 0
		if in.CanvasPublicID != "" {
			canvas, err := loadImageCanvasByPublicID(tx, in.UserID, in.CanvasPublicID)
			if err != nil && !errors.Is(err, ErrImageCanvasNotFound) {
				return err
			}
			if canvas != nil {
				canvasID = canvas.Id
			}
		}
		// A canvas that no longer exists (an empty one another tab replaced)
		// is not an error: the results go to the active canvas instead.
		if canvasID == 0 && state.ActiveCanvasId != nil {
			canvasID = *state.ActiveCanvasId
		}

		row := ImageJob{
			PublicId:       publicID,
			UserId:         in.UserID,
			IdempotencyKey: in.IdempotencyKey,
			Kind:           in.Kind,
			Prompt:         LongText(in.Prompt),
			Model:          in.Model,
			Size:           in.Size,
			Quality:        in.Quality,
			N:              in.N,
			UsingGroup:     in.UsingGroup,
			SourceRef:      in.SourceRef,
			CanvasId:       canvasID,
			Status:         ImageJobQueued,
			NodeName:       in.NodeName,
			CreatedAt:      now,
		}
		if err := tx.Create(&row).Error; err != nil {
			return err
		}
		job, created = &row, true
		return nil
	})
	if err != nil {
		return nil, false, err
	}
	return job, created, nil
}

// GetImageJob returns one of the user's jobs; another user's job and a
// missing one are indistinguishable.
func GetImageJob(userID int, publicID string) (*ImageJob, error) {
	if !imageJobIDPattern.MatchString(publicID) {
		return nil, ErrImageJobNotFound
	}
	var job ImageJob
	err := DB.Where("user_id = ? AND public_id = ?", userID, publicID).First(&job).Error
	if errors.Is(err, gorm.ErrRecordNotFound) {
		return nil, ErrImageJobNotFound
	}
	if err != nil {
		return nil, err
	}
	return &job, nil
}

var imageJobIDPattern = regexp.MustCompile(`^job_[a-z0-9]{20}$`)

// IsImageJobID reports whether s is a well-formed job id.
func IsImageJobID(s string) bool { return imageJobIDPattern.MatchString(s) }

// ListActiveImageJobs returns the user's jobs that are still in flight or
// finished within ImageJobRecentWindow, newest first.
func ListActiveImageJobs(userID int) ([]ImageJob, error) {
	var jobs []ImageJob
	cutoff := common.GetTimestamp() - ImageJobRecentWindow
	err := DB.Where("user_id = ? AND (status IN ? OR finished_at >= ?)",
		userID, []string{ImageJobQueued, ImageJobRunning}, cutoff).
		Order("created_at DESC, id DESC").Limit(ImageJobListMax).Find(&jobs).Error
	return jobs, err
}

// GetImageCanvasPublicIDs maps internal canvas ids of the user to public ids
// (deleted canvases are absent).
func GetImageCanvasPublicIDs(userID int, ids []int) (map[int]string, error) {
	out := make(map[int]string, len(ids))
	if len(ids) == 0 {
		return out, nil
	}
	var rows []ImageCanvas
	if err := DB.Select("id", "public_id").Where("user_id = ? AND id IN ?", userID, ids).Find(&rows).Error; err != nil {
		return nil, err
	}
	for _, row := range rows {
		out[row.Id] = row.PublicId
	}
	return out, nil
}

// CancelQueuedImageJob cancels a job that has not reached the upstream. A
// running job answers ErrImageJobAlreadyRunning, a finished one
// ErrImageJobFinished; canceling a canceled job is a no-op success.
func CancelQueuedImageJob(userID int, publicID string) (*ImageJob, error) {
	job, err := GetImageJob(userID, publicID)
	if err != nil {
		return nil, err
	}
	res := DB.Model(&ImageJob{}).Where("id = ? AND status = ?", job.Id, ImageJobQueued).
		Updates(map[string]any{"status": ImageJobCanceled, "finished_at": common.GetTimestamp()})
	if res.Error != nil {
		return nil, res.Error
	}
	job, err = GetImageJob(userID, publicID)
	if err != nil {
		return nil, err
	}
	switch job.Status {
	case ImageJobCanceled:
		return job, nil
	case ImageJobRunning, ImageJobQueued:
		return nil, ErrImageJobAlreadyRunning
	}
	return nil, ErrImageJobFinished
}

// ClaimImageJob moves a queued job to running for this node. It returns false
// when the job was canceled (or is no longer queued) and must not be executed.
func ClaimImageJob(publicID, nodeName string) (bool, error) {
	now := common.GetTimestamp()
	res := DB.Model(&ImageJob{}).Where("public_id = ? AND status = ?", publicID, ImageJobQueued).
		Updates(map[string]any{"status": ImageJobRunning, "started_at": now, "heartbeat_at": now, "node_name": nodeName})
	return res.RowsAffected == 1, res.Error
}

// HeartbeatImageJob proves the job's runner is alive.
func HeartbeatImageJob(publicID string) error {
	return DB.Model(&ImageJob{}).Where("public_id = ? AND status = ?", publicID, ImageJobRunning).
		Update("heartbeat_at", common.GetTimestamp()).Error
}

// FailImageJob ends a queued or running job. requestID and quota are kept when
// the request reached billing (storage_error), so an administrator can find
// the charge in the usage log.
func FailImageJob(publicID, reason, requestID string, quota *int) (bool, error) {
	res := DB.Model(&ImageJob{}).
		Where("public_id = ? AND status IN ?", publicID, []string{ImageJobQueued, ImageJobRunning}).
		Updates(map[string]any{
			"status":         ImageJobFailed,
			"failure_reason": reason,
			"request_id":     requestID,
			"quota":          quota,
			"finished_at":    common.GetTimestamp(),
		})
	return res.RowsAffected == 1, res.Error
}

// SplitImageQuota divides one request's quota over count images. The
// remainder goes one unit at a time to the first images, so the shares always
// add up to the total. A nil total (unknown) gives nil shares, never zero.
func SplitImageQuota(total *int, count int) []*int {
	shares := make([]*int, count)
	if total == nil || count <= 0 || *total < 0 {
		return shares
	}
	base, rest := *total/count, *total%count
	for i := range shares {
		share := base
		if i < rest {
			share++
		}
		shares[i] = &share
	}
	return shares
}

// ImageJobOutcome is what a finished upstream call produced.
type ImageJobOutcome struct {
	// Images are the prepared library rows (files already stored); PublicId,
	// Kind, dimensions, keys and quota share are set, ids are not.
	Images    []UserImage
	RequestID string
	Quota     *int
}

// CompleteImageJob stores the results in one transaction: the library rows,
// the links from the source to every result, membership of the job's canvas
// (when it still exists and has room) and the job's own final state. The
// per-user image limit is not applied here: the capacity was reserved at
// submission and the request is already billed.
func CompleteImageJob(userID int, jobPublicID string, outcome ImageJobOutcome) (*ImageJob, error) {
	var done *ImageJob
	err := DB.Transaction(func(tx *gorm.DB) error {
		if _, err := lockImageStudioUser(tx, userID); err != nil {
			return err
		}
		var job ImageJob
		if err := lockForUpdate(tx).Where("user_id = ? AND public_id = ?", userID, jobPublicID).First(&job).Error; err != nil {
			return err
		}
		recoverable := job.Status == ImageJobRunning ||
			(job.Status == ImageJobFailed && job.FailureReason == ImageFailureInterrupted)
		if !recoverable {
			return ErrImageJobFinished
		}
		now := common.GetTimestamp()
		refs := make([]string, 0, len(outcome.Images))
		for i := range outcome.Images {
			img := outcome.Images[i]
			img.Id = 0
			img.UserId = userID
			img.JobPublicId = job.PublicId
			img.RequestId = outcome.RequestID
			if img.CreatedAt == 0 {
				img.CreatedAt = now
			}
			if err := tx.Create(&img).Error; err != nil {
				return err
			}
			refs = append(refs, img.PublicId)
		}

		if job.SourceRef != "" {
			visible, err := imageRefsVisible(tx, userID, []string{job.SourceRef})
			if err != nil {
				return err
			}
			if visible[job.SourceRef] {
				links := make([]ImageLink, 0, len(refs))
				for _, ref := range refs {
					links = append(links, ImageLink{UserId: userID, FromRef: job.SourceRef, ToRef: ref, CreatedAt: now})
				}
				if len(links) > 0 {
					if err := tx.Create(&links).Error; err != nil {
						return err
					}
				}
			}
		}
		if err := addJobResultsToCanvas(tx, userID, job, refs, now); err != nil {
			return err
		}

		encoded, err := common.Marshal(refs)
		if err != nil {
			return err
		}
		updates := map[string]any{
			"status":         ImageJobSucceeded,
			"failure_reason": "",
			"request_id":     outcome.RequestID,
			"quota":          outcome.Quota,
			"result_refs":    string(encoded),
			"finished_at":    now,
		}
		if err := tx.Model(&ImageJob{}).Where("id = ?", job.Id).Updates(updates).Error; err != nil {
			return err
		}
		if err := tx.Where("id = ?", job.Id).First(&job).Error; err != nil {
			return err
		}
		done = &job
		return nil
	})
	if err != nil {
		return nil, err
	}
	return done, nil
}

// addJobResultsToCanvas puts the edit's source and the results on the canvas
// that was active at submission. A deleted canvas or a full one is skipped:
// the images are in the library either way.
func addJobResultsToCanvas(tx *gorm.DB, userID int, job ImageJob, results []string, now int64) error {
	if job.CanvasId == 0 {
		return nil
	}
	canvas, err := loadImageCanvasByID(tx, userID, job.CanvasId)
	if err != nil {
		return err
	}
	if canvas == nil {
		common.SysLog(common.LogText("image studio: canvas of job %s no longer exists, results not placed", job.PublicId))
		return nil
	}
	wanted := make([]string, 0, len(results)+1)
	if job.SourceRef != "" {
		visible, err := imageRefsVisible(tx, userID, []string{job.SourceRef})
		if err != nil {
			return err
		}
		if visible[job.SourceRef] {
			wanted = append(wanted, job.SourceRef)
		}
	}
	wanted = append(wanted, results...)
	if len(wanted) == 0 {
		return nil
	}
	var have []string
	if err := tx.Model(&ImageCanvasItem{}).Where("canvas_id = ? AND image_ref IN ?", canvas.Id, wanted).
		Pluck("image_ref", &have).Error; err != nil {
		return err
	}
	existing := make(map[string]bool, len(have))
	for _, ref := range have {
		existing[ref] = true
	}
	fresh := make([]ImageCanvasItem, 0, len(wanted))
	for _, ref := range wanted {
		if !existing[ref] {
			fresh = append(fresh, ImageCanvasItem{CanvasId: canvas.Id, ImageRef: ref, UserId: userID, AddedAt: now})
		}
	}
	if len(fresh) == 0 {
		return nil
	}
	count, err := countImageCanvasItems(tx, canvas.Id)
	if err != nil {
		return err
	}
	if int(count)+len(fresh) > ImageCanvasItemsMax {
		common.SysLog(common.LogText("image studio: canvas of job %s is full, results not placed", job.PublicId))
		return nil
	}
	if err := tx.Create(&fresh).Error; err != nil {
		return err
	}
	return bumpImageCanvas(tx, userID, canvas.Id, now)
}

// ReapImageJobs marks jobs whose runner is gone as failed/interrupted: running
// jobs whose heartbeat is older than ImageJobRunningStale (a node that is
// merely slow keeps heartbeating and is left alone) and queued jobs that never
// started within the timeout plus a grace period. Whether such a job was charged is for the usage log to
// say. It returns how many jobs were marked.
func ReapImageJobs(jobTimeoutSeconds int) (int64, error) {
	now := common.GetTimestamp()
	cutoff := now - int64(jobTimeoutSeconds) - ImageJobReapGrace
	staleHeartbeat := now - ImageJobRunningStale
	updates := map[string]any{
		"status":         ImageJobFailed,
		"failure_reason": ImageFailureInterrupted,
		"finished_at":    now,
	}
	running := DB.Model(&ImageJob{}).Where("status = ? AND heartbeat_at < ?", ImageJobRunning, staleHeartbeat).Updates(updates)
	if running.Error != nil {
		return 0, running.Error
	}
	queued := DB.Model(&ImageJob{}).Where("status = ? AND created_at < ?", ImageJobQueued, cutoff).Updates(updates)
	if queued.Error != nil {
		return running.RowsAffected, queued.Error
	}
	return running.RowsAffected + queued.RowsAffected, nil
}

// HasInFlightImageJobs reports whether any job is queued or running, so the
// reaper keeps watching even after an administrator removed every model.
func HasInFlightImageJobs() (bool, error) {
	var n int64
	err := DB.Model(&ImageJob{}).Where("status IN ?", []string{ImageJobQueued, ImageJobRunning}).Limit(1).Count(&n).Error
	return n > 0, err
}

// PurgeFinishedImageJobs deletes jobs that finished more than
// ImageJobRetention ago and returns how many were removed. Queued and running
// jobs are never touched.
func PurgeFinishedImageJobs() (int64, error) {
	cutoff := common.GetTimestamp() - ImageJobRetention
	result := DB.Where("status NOT IN ? AND finished_at > 0 AND finished_at < ?", []string{ImageJobQueued, ImageJobRunning}, cutoff).
		Delete(&ImageJob{})
	return result.RowsAffected, result.Error
}
