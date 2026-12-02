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
import { trackFeature, type ImageFailureReason } from '@/lib/analytics'

import type { ImageJob } from '../types'

/**
 * The analytics events of the image pages. Counts and enums only: never a prompt, a canvas name,
 * an image or job id, a model name or an amount (the behavior-analytics zero-context rule). Each
 * function is a no-op while analytics is off.
 */

const MAX_COUNT = 8

const boundedCount = (n: number): number =>
  Number.isFinite(n) ? Math.min(Math.max(Math.trunc(n), 0), MAX_COUNT) : 0

const FAILURE_REASONS: readonly ImageFailureReason[] = [
  'content_policy',
  'quota_insufficient',
  'upstream_error',
  'timeout',
  'storage_error',
  'interrupted',
  'invalid_response',
  'source_unavailable',
  'model_unavailable',
]

/** The server's failure reason when it is one we know, else `other`. */
export function failureBucket(reason: string | null): ImageFailureReason {
  return FAILURE_REASONS.find((known) => known === reason) ?? 'other'
}

/** A request the server accepted. */
export function trackImageSubmitted(job: Pick<ImageJob, 'kind' | 'count'>) {
  const count = Math.max(boundedCount(job.count), 1)
  if (job.kind === 'edit') trackFeature('images.edit_submitted', { count })
  else trackFeature('images.generate_submitted', { count })
}

/** A request this page submitted reached its end (canceled requests are not an outcome). */
export function trackImageFinished(
  job: Pick<ImageJob, 'kind' | 'status' | 'failureReason' | 'resultRefs'>
) {
  const edit = job.kind === 'edit'
  if (job.status === 'succeeded') {
    trackFeature('images.generate_succeeded', {
      edit,
      count: boundedCount(job.resultRefs.length),
    })
  } else if (job.status === 'failed') {
    trackFeature('images.generate_failed', {
      edit,
      failure_reason: failureBucket(job.failureReason),
    })
  }
}

export const trackCanvasCleared = () => trackFeature('images.canvas_cleared')
export const trackHistoryOpened = () => trackFeature('images.history_opened')
export const trackLinkCreated = () => trackFeature('images.link_created')

// The welcome panel and the first-image flow (signup-to-gallery). No ids, prompts or amounts.
export const trackWelcomeShown = () => trackFeature('images.welcome_shown')
export const trackWelcomeCta = () => trackFeature('images.welcome_cta')
export const trackWelcomeDismissed = () =>
  trackFeature('images.welcome_dismissed')
export const trackIntentUsed = (kind: 'use' | 'edit') =>
  trackFeature('images.intent_used', { kind })
export const trackNextStep = (action: 'canvas' | 'gallery' | 'keys') =>
  trackFeature('images.next_step', { action })
