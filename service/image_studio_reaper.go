package service

import (
	"context"
	"time"

	"github.com/QuantumNous/new-api/common"
	"github.com/QuantumNous/new-api/model"
	"github.com/QuantumNous/new-api/setting/operation_setting"
)

// imageJobReaper marks image jobs whose runner died (node crash, kill -9) as
// failed/interrupted. It is a scheduled system task, so the per-type lease
// lets exactly one node run it, and it only touches jobs whose heartbeat has
// stopped: a job that is merely slow keeps heartbeating and is never touched,
// and a restarting node does not fail the jobs other nodes are running.
type imageJobReaper struct{}

func init() {
	RegisterSystemTaskHandler(imageJobReaper{})
}

func (imageJobReaper) Type() string { return model.SystemTaskTypeImageJobReap }

// Enabled is false on installations that never offered image models, so they
// get no periodic task rows.
func (imageJobReaper) Enabled() bool {
	if len(operation_setting.GetImageStudioSetting().Models) > 0 {
		return true
	}
	inFlight, err := model.HasInFlightImageJobs()
	return err == nil && inFlight
}

func (imageJobReaper) Interval() time.Duration { return 2 * time.Minute }

func (imageJobReaper) NewPayload() any { return nil }

func (imageJobReaper) Run(_ context.Context, task *model.SystemTask, runnerID string) {
	reaped, err := model.ReapImageJobs(operation_setting.GetImageStudioSetting().JobTimeoutSeconds)
	status, message := model.SystemTaskStatusSucceeded, ""
	if err != nil {
		status, message = model.SystemTaskStatusFailed, "image job reaper failed"
	}
	purged, purgeErr := model.PurgeFinishedImageJobs()
	if purgeErr != nil {
		status, message = model.SystemTaskStatusFailed, "image job purge failed"
	}
	if reaped > 0 {
		common.SysLog(common.LogText("image studio: marked %d image job(s) as interrupted", reaped))
	}
	if finishErr := model.FinishSystemTask(task.TaskID, runnerID, status, map[string]int64{"reaped": reaped, "purged": purged}, message); finishErr != nil {
		common.SysError(common.LogText("image studio: could not save the reaper result"))
	}
}
