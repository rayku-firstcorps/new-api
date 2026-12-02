/*
Copyright (C) 2023-2026 QuantumNous

This program is free software: you can redistribute it and/or modify
it under the terms of the GNU Affero General Public License as
published by the Free Software Foundation, either version 3 of the
License, or (at your option) any later version.

This program is distributed in the hope that it will be useful,
but WITHOUT ANY WARRANTY; without even the implied warranty of
MERCHANTABILITY or FITNESS FOR A PARTICULAR PURPOSE. See the
GNU Affero General Public License for more details.

You should have received a copy of the GNU Affero General Public License
along with this program. If not, see <https://www.gnu.org/licenses/>.

For commercial licensing, please contact support@quantumnous.com
*/
import type { ImageFailureReason, ImageJob } from '../types'
import { failureIsRetryable, isTerminal } from './images'

/**
 * What the job list offers for a job, as codes (the components own the wording). Pure and
 * DOM-free.
 */

export type CancelMode =
  /** Queued: the request has not reached the upstream, so it can really be canceled. */
  | 'cancel'
  /** Running: the upstream call cannot be aborted; the button only stops waiting (D4). */
  | 'stop_waiting'

export function cancelModeOf(
  job: Pick<ImageJob, 'status'> | undefined
): CancelMode | null {
  if (job?.status === 'queued') return 'cancel'
  if (job?.status === 'running') return 'stop_waiting'
  return null
}

/** Ids to show: the tracked ones the user has not dismissed, oldest first (submission order). */
export function visibleJobIds(
  tracked: readonly string[],
  dismissed: ReadonlySet<string>
): string[] {
  return tracked.filter((id) => !dismissed.has(id))
}

/**
 * Jobs of the server's active list a reloaded page should track again: still queued or running,
 * not tracked yet and not dismissed. Finished jobs are not restored (their images are in the
 * library already).
 */
export function restorableJobs(
  active: readonly ImageJob[],
  tracked: readonly string[],
  dismissed: ReadonlySet<string>
): ImageJob[] {
  const known = new Set(tracked)
  return active
    .filter(
      (job) =>
        !isTerminal(job.status) && !known.has(job.id) && !dismissed.has(job.id)
    )
    .sort((a, b) => Date.parse(a.createdAt) - Date.parse(b.createdAt))
}

export type FailureActions = {
  /** Submit the same request again (a new idempotency key, a new charge). */
  retry: boolean
  /** Put the request back into the composer. */
  editPrompt: boolean
  /** Link to the wallet. */
  addCredits: boolean
  /** The request may have been billed: point at the usage log. */
  checkUsage: boolean
}

/**
 * Actions after a failure. Only an upstream error or a timeout is retried as it is; an
 * interrupted request or a storage error may already have been charged, so those point at the
 * usage log instead of inviting a second charge.
 */
export function failureActions(reason: ImageFailureReason): FailureActions {
  return {
    retry: failureIsRetryable(reason),
    editPrompt: reason !== 'quota_insufficient',
    addCredits: reason === 'quota_insufficient',
    checkUsage:
      reason === 'interrupted' ||
      reason === 'storage_error' ||
      reason === 'timeout',
  }
}

/** The composer values of a job (what "Edit prompt" and "Try again" restore). */
export function jobToParams(job: ImageJob) {
  return {
    model: job.model,
    prompt: job.prompt,
    size: job.size,
    quality: job.quality,
    count: job.count,
    sourceRef: job.sourceRef,
  }
}
