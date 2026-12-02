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
import {
  IMAGE_POLL_HIDDEN_MS,
  IMAGE_POLL_MAX_MS,
  IMAGE_POLL_MIN_MS,
} from '../constants'
import type {
  GeneratedImage,
  ImageFailureReason,
  ImageJob,
  ImageModelConfig,
  ImageParams,
  ImageRatio,
  ImageSort,
} from '../types'

/**
 * Pure, DOM-free logic of the image pages: params, validation, ratios, sorting and job helpers.
 * It never invents a model, size or price: everything comes from the `ImageModelConfig` it is
 * given, and it works for an empty model list. User-facing text lives with the components; this
 * file only returns codes.
 */

// --------------------------------------------------------------------- params and validation

/** Fields of `ImageParams` that `coerceParamsForModel` can change. */
export type CoercedField = 'size' | 'quality' | 'count' | 'sourceRef'

/** First size, first quality, one image. The prompt starts empty. */
export function defaultImageParams(
  model: ImageModelConfig,
  prompt = ''
): ImageParams {
  return {
    model: model.model,
    prompt,
    size: model.sizes[0] ?? '',
    quality: model.qualities[0] ?? '',
    count: 1,
    sourceRef: null,
  }
}

/**
 * Switches `params` to `model`, keeping the prompt. A size, quality or count the new model does
 * not support falls back to its default, and a model that cannot edit drops the source;
 * `changed` lists those fields (in a stable order) so the UI can say "Size changed to …".
 */
export function coerceParamsForModel(
  params: ImageParams,
  model: ImageModelConfig
): { params: ImageParams; changed: CoercedField[] } {
  const defaults = defaultImageParams(model, params.prompt)
  const changed: CoercedField[] = []
  const sizeOk = model.sizes.includes(params.size)
  const qualityOk = model.qualities.includes(params.quality)
  const countOk =
    Number.isInteger(params.count) &&
    params.count >= 1 &&
    params.count <= model.maxImages
  const sourceOk = params.sourceRef === null || model.supportsEdit
  if (!sizeOk) changed.push('size')
  if (!qualityOk) changed.push('quality')
  if (!countOk) changed.push('count')
  if (!sourceOk) changed.push('sourceRef')
  return {
    params: {
      model: model.model,
      prompt: params.prompt,
      size: sizeOk ? params.size : defaults.size,
      quality: qualityOk ? params.quality : defaults.quality,
      count: countOk ? params.count : defaults.count,
      sourceRef: sourceOk ? params.sourceRef : null,
    },
    changed,
  }
}

/** Prompt length in characters (code points), the same count the server uses. */
export const promptLength = (prompt: string): number => [...prompt].length

export type ImageParamError =
  | 'prompt_required'
  | 'prompt_too_long'
  | 'size_unsupported'
  | 'quality_unsupported'
  | 'count_out_of_range'
  | 'model_unavailable'
  /** The model cannot edit images. */
  | 'source_unsupported'

export type ImageParamField =
  | 'model'
  | 'prompt'
  | 'size'
  | 'quality'
  | 'count'
  | 'sourceRef'

export const IMAGE_PARAM_ERROR_FIELD: Record<ImageParamError, ImageParamField> =
  {
    prompt_required: 'prompt',
    prompt_too_long: 'prompt',
    size_unsupported: 'size',
    quality_unsupported: 'quality',
    count_out_of_range: 'count',
    model_unavailable: 'model',
    source_unsupported: 'sourceRef',
  }

/** At most one error code per field. An empty object means the params are valid. */
export type ImageParamErrors = Partial<Record<ImageParamField, ImageParamError>>

/**
 * Validates `params` against `model` (`undefined` = the model is not available). The server
 * validates again and is the authority.
 */
export function validateImageParams(
  params: ImageParams,
  model: ImageModelConfig | undefined,
  limits: { maxPromptChars?: number } = {}
): ImageParamErrors {
  const errors: ImageParamErrors = {}
  if (params.prompt.trim() === '') errors.prompt = 'prompt_required'
  if (!model) {
    errors.model = 'model_unavailable'
    return errors
  }
  const maxPrompt = limits.maxPromptChars ?? Infinity
  if (!errors.prompt && promptLength(params.prompt) > maxPrompt) {
    errors.prompt = 'prompt_too_long'
  }
  if (!model.sizes.includes(params.size)) errors.size = 'size_unsupported'
  if (!model.qualities.includes(params.quality)) {
    errors.quality = 'quality_unsupported'
  }
  if (
    !Number.isInteger(params.count) ||
    params.count < 1 ||
    params.count > model.maxImages
  ) {
    errors.count = 'count_out_of_range'
  }
  if (params.sourceRef !== null && !model.supportsEdit) {
    errors.sourceRef = 'source_unsupported'
  }
  return errors
}

/**
 * Idempotency "params signature": a new key is needed only when this changes (a network retry of
 * the same request keeps the key, so it is never billed twice). Memory only.
 */
export function paramsSignature(params: ImageParams): string {
  return JSON.stringify([
    params.model,
    params.size,
    params.quality,
    params.count,
    params.sourceRef,
    params.prompt,
  ])
}

// ----------------------------------------------------------------------------- size and ratio

/** Width and height within 2% of each other count as square. */
export function ratioOf(width: number, height: number): ImageRatio {
  if (!(width > 0) || !(height > 0)) return 'square'
  const r = width / height
  if (Math.abs(r - 1) <= 0.02) return 'square'
  return r > 1 ? 'landscape' : 'portrait'
}

const gcd = (a: number, b: number): number => (b === 0 ? a : gcd(b, a % b))

/** Common ratios that a non-round pixel size (1672 x 941) is shown as. */
const COMMON_RATIOS: readonly [number, number][] = [
  [1, 1],
  [5, 4],
  [4, 3],
  [3, 2],
  [16, 10],
  [16, 9],
  [2, 1],
  [21, 9],
  [4, 5],
  [3, 4],
  [2, 3],
  [10, 16],
  [9, 16],
  [1, 2],
  [9, 21],
]
const RATIO_SNAP = 0.015
const RATIO_MAX_TERM = 21

/**
 * Reduced ratio label (`1:1`, `3:2`, `16:9`). Sizes whose reduced ratio has a term above 21 snap
 * to the nearest common ratio within 1.5% (1672 x 941 gives `16:9`), otherwise the reduced form is
 * used.
 */
export function ratioLabel(width: number, height: number): string {
  const w = Math.round(width)
  const h = Math.round(height)
  if (!(w > 0) || !(h > 0)) return '1:1'
  const d = gcd(w, h)
  const rw = w / d
  const rh = h / d
  if (rw <= RATIO_MAX_TERM && rh <= RATIO_MAX_TERM) return `${rw}:${rh}`
  const r = w / h
  let best: [number, number] | null = null
  let bestDiff = RATIO_SNAP
  for (const c of COMMON_RATIOS) {
    const diff = Math.abs(r / (c[0] / c[1]) - 1)
    if (diff < bestDiff) {
      best = c
      bestDiff = diff
    }
  }
  return best ? `${best[0]}:${best[1]}` : `${rw}:${rh}`
}

/** CSS `aspect-ratio` value (`'1536 / 1024'`), so the box keeps its height before the image loads. */
export function aspectRatioStyle(width: number, height: number): string {
  const w = Math.floor(width)
  const h = Math.floor(height)
  return w > 0 && h > 0 ? `${w} / ${h}` : '1 / 1'
}

/** `1024 × 1024` (numbers only). */
export const formatImageSize = (width: number, height: number): string =>
  `${Math.round(width)} × ${Math.round(height)}`

// --------------------------------------------------------------------------------- sorting

type SortKey = Pick<GeneratedImage, 'createdAt' | 'id'>

/** Total order: `createdAt`, then `id`. Negative = `a` comes first when sorting `newest`. */
function compareNewest(a: SortKey, b: SortKey): number {
  const dt = Date.parse(b.createdAt) - Date.parse(a.createdAt)
  if (dt !== 0 && !Number.isNaN(dt)) return dt
  if (a.id < b.id) return 1
  return a.id > b.id ? -1 : 0
}

/** Sorted copy (stable: ties on `createdAt` are broken by `id`, like the server's cursor). */
export function sortImages(
  images: readonly GeneratedImage[],
  sort: ImageSort
): GeneratedImage[] {
  const out = [...images]
  return out.sort((a, b) =>
    sort === 'newest' ? compareNewest(a, b) : compareNewest(b, a)
  )
}

/** Moves the images of one job next to each other (at the position of the job's first image). */
export function groupByJob(
  images: readonly GeneratedImage[]
): GeneratedImage[] {
  const groups = new Map<string, GeneratedImage[]>()
  let loose = 0
  for (const img of images) {
    const key = img.jobId ?? `solo:${loose++}`
    const group = groups.get(key)
    if (group) group.push(img)
    else groups.set(key, [img])
  }
  return [...groups.values()].flat()
}

// ------------------------------------------------------------------------------------ jobs

export function isTerminal(status: ImageJob['status']): boolean {
  return status === 'succeeded' || status === 'failed' || status === 'canceled'
}

/** Key of the progress label. `partial` = succeeded with fewer images than requested. */
export type ImageProgressKey = ImageJob['status'] | 'partial'

export function jobProgressKey(
  job: Pick<ImageJob, 'status' | 'resultRefs' | 'count'>
): ImageProgressKey {
  if (job.status === 'succeeded' && job.resultRefs.length < job.count) {
    return 'partial'
  }
  return job.status
}

/**
 * Delay before poll number `attempt` (0-based): 2s, growing by 0.5s per poll up to 5s. While the
 * page is hidden the delay is a flat 15s.
 */
export function nextPollDelay(attempt: number, hidden = false): number {
  if (hidden) return IMAGE_POLL_HIDDEN_MS
  const n = Number.isFinite(attempt) ? Math.max(0, Math.floor(attempt)) : 0
  return Math.min(IMAGE_POLL_MAX_MS, IMAGE_POLL_MIN_MS + n * 500)
}

/** Only an upstream failure or a timeout may be retried as it is. */
export function failureIsRetryable(reason: ImageFailureReason): boolean {
  return reason === 'upstream_error' || reason === 'timeout'
}

/**
 * The request may already have been billed even though the job failed (the upstream answered but
 * the result was lost, or the process stopped mid-request). The copy must say "check Usage" and
 * never claim "not charged".
 */
export function failureMayHaveCharged(reason: ImageFailureReason): boolean {
  return (
    reason === 'interrupted' ||
    reason === 'storage_error' ||
    reason === 'timeout'
  )
}
