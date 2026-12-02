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
import type { GeneratedImage } from '../types'

/** First and last second of the UTC month of `now` (unix seconds), the range of the summary. */
export function monthRangeUtc(now: number): { from: number; to: number } {
  const date = new Date(now)
  const start = Date.UTC(date.getUTCFullYear(), date.getUTCMonth(), 1)
  const next = Date.UTC(date.getUTCFullYear(), date.getUTCMonth() + 1, 1)
  return { from: Math.floor(start / 1000), to: Math.floor(next / 1000) - 1 }
}

export type PeriodSummary = {
  /** Generated and edited images (uploads are sources, not something made). */
  count: number
  /** Sum of the known quotas; `null` when no image has a known quota. */
  quota: number | null
  /** Images whose quota is unknown (never counted as 0). */
  unpriced: number
}

/** Totals of the images made in a period. A `null` quota is unpriced, never zero. */
export function summarizeImages(
  images: readonly Pick<GeneratedImage, 'kind' | 'quota'>[]
): PeriodSummary {
  let count = 0
  let unpriced = 0
  let quota: number | null = null
  for (const image of images) {
    if (image.kind === 'upload') continue
    count += 1
    if (image.quota === null) unpriced += 1
    else quota = (quota ?? 0) + image.quota
  }
  return { count, quota, unpriced }
}
