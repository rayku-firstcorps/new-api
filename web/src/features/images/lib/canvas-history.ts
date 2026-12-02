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
import type { ImageJob } from '../types'
import type { CanvasSummary } from './image-canvases'
import { isTerminal } from './images'

/**
 * Pure rules of the canvas history: which requests will still land on a canvas that is being
 * cleared, whether another tab moved the active canvas, and how a rename answer is read. No React
 * and no strings (the components own the wording).
 */

/**
 * The requests that have not finished and will put their result on `canvasId`: the ones submitted
 * for it, and the ones submitted without a canvas (the server then used the active one).
 */
export function pendingJobsOn(
  jobs: readonly ImageJob[],
  canvasId: string | null
): ImageJob[] {
  if (canvasId === null) return []
  return jobs.filter(
    (job) =>
      !isTerminal(job.status) &&
      (job.canvasId === null || job.canvasId === canvasId)
  )
}

/**
 * How many unfinished requests belong to a canvas other than `canvasId` (they keep counting for
 * the composer's limits even though their ghost nodes are not drawn here).
 */
export function pendingJobsElsewhere(
  jobs: readonly ImageJob[],
  canvasId: string | null
): number {
  return jobs.filter(
    (job) =>
      !isTerminal(job.status) &&
      job.canvasId !== null &&
      job.canvasId !== canvasId
  ).length
}

/**
 * The canvas another tab made active, or `null` when this tab already shows the server's active
 * canvas or the viewer already dismissed that very notice.
 */
export function movedElsewhere<T extends Pick<CanvasSummary, 'id'>>(args: {
  shownId: string | null
  remote: T
  dismissedId: string | null
}): T | null {
  if (args.shownId === null || args.remote.id === args.shownId) return null
  if (args.remote.id === args.dismissedId) return null
  return args.remote
}

/** Whether a failed rename lost the race for the name (the server sent its newer summary). */
export function isStaleRename(
  current: CanvasSummary | null,
  sentVersion: number
): current is CanvasSummary {
  return current !== null && current.version !== sentVersion
}
