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
  IMAGE_MAX_Q_LENGTH,
  IMAGE_PAGE_MAX,
  IMAGE_PAGE_SIZE,
} from '../constants'
import type { GeneratedImage, ImageKind, ImageQuery, ImageSort } from '../types'
import { sortImages } from './images'

/**
 * Pure, DOM-free helpers of the image gallery: prompt snippets for labels, the silent-refresh
 * merge, delete focus, active-filter chips and the parameters of a library request. User-facing
 * text lives with the components.
 */

export const DEFAULT_IMAGE_QUERY: ImageQuery = {
  q: '',
  model: null,
  kind: null,
  favoritesOnly: false,
  from: null,
  to: null,
  sort: 'newest',
  image: null,
  scope: 'showcase',
}

// ------------------------------------------------------------------------------------ prompts

export const PROMPT_LABEL_CHARS = 80
export const PROMPT_ALT_CHARS = 120

/**
 * The first `max` characters (code points, never half a surrogate pair) of `prompt` with runs of
 * whitespace collapsed. For `aria-label`s and `alt` text only: the result is plain text and is
 * never used in a URL, style or file name.
 */
export function promptSnippet(prompt: string, max: number): string {
  const flat = prompt.replaceAll(/\s+/g, ' ').trim()
  const chars = [...flat]
  return chars.length <= max ? flat : chars.slice(0, max).join('')
}

/** `7s`, `1m 05s`: elapsed time of a pending card. */
export function formatElapsed(ms: number): string {
  const total = Math.max(0, Math.floor((Number.isFinite(ms) ? ms : 0) / 1000))
  if (total < 60) return `${total}s`
  const m = Math.floor(total / 60)
  const s = total % 60
  return `${m}m ${String(s).padStart(2, '0')}s`
}

// ---------------------------------------------------------------------------------- list ops

/** Copy of `images` without the images whose id is in `ids`. */
export function dropImages(
  images: readonly GeneratedImage[],
  ids: ReadonlySet<string>
): GeneratedImage[] {
  return images.filter((img) => !ids.has(img.id))
}

/** Splits `ids` into chunks of at most `size` (`POST /api/images/delete` takes 100 ids). */
export function chunkIds(ids: readonly string[], size: number): string[][] {
  const n = Math.max(1, Math.floor(size))
  const out: string[][] = []
  for (let i = 0; i < ids.length; i += n) out.push(ids.slice(i, i + n))
  return out
}

/**
 * Silent refresh: folds a freshly loaded first page into the images already on screen. Fresh
 * copies win (favorites), images the user already loaded further down are kept, and the result
 * is sorted again. No card disappears or jumps because a job finished.
 */
export function mergeFirstPage(
  existing: readonly GeneratedImage[],
  fresh: readonly GeneratedImage[],
  sort: ImageSort
): GeneratedImage[] {
  const freshIds = new Set(fresh.map((img) => img.id))
  return sortImages(
    [...fresh, ...existing.filter((img) => !freshIds.has(img.id))],
    sort
  )
}

/**
 * Where focus goes after `removed` images left `orderedIds` (the cards in display order): the
 * first remaining card after the first removed one, else the last remaining card before it, else
 * `null` (the composer).
 */
export function nextFocusId(
  orderedIds: readonly string[],
  removed: ReadonlySet<string>
): string | null {
  const first = orderedIds.findIndex((id) => removed.has(id))
  if (first === -1) return null
  for (let i = first + 1; i < orderedIds.length; i++) {
    const id = orderedIds[i]
    if (id !== undefined && !removed.has(id)) return id
  }
  for (let i = first - 1; i >= 0; i--) {
    const id = orderedIds[i]
    if (id !== undefined && !removed.has(id)) return id
  }
  return null
}

// ------------------------------------------------------------------------------------ chips

export type ImageChip =
  | { id: string; kind: 'q'; value: string }
  | { id: string; kind: 'model'; value: string }
  | { id: string; kind: 'type'; value: ImageKind }
  | { id: string; kind: 'favorites'; value: true }
  | { id: string; kind: 'range'; value: { from: string; to: string } }

/** Active filters in display order (sort, the open image and the tab are not chips). */
export function getImageChips(query: ImageQuery): ImageChip[] {
  const chips: ImageChip[] = []
  const q = query.q.trim()
  if (q) chips.push({ id: 'q', kind: 'q', value: q })
  if (query.model) {
    chips.push({ id: `m:${query.model}`, kind: 'model', value: query.model })
  }
  if (query.kind) chips.push({ id: 'type', kind: 'type', value: query.kind })
  if (query.favoritesOnly) {
    chips.push({ id: 'fav', kind: 'favorites', value: true })
  }
  if (query.from && query.to) {
    chips.push({
      id: 'range',
      kind: 'range',
      value: { from: query.from, to: query.to },
    })
  }
  return chips
}

export function removeImageChip(
  query: ImageQuery,
  chip: ImageChip
): ImageQuery {
  switch (chip.kind) {
    case 'q':
      return { ...query, q: '' }
    case 'model':
      return { ...query, model: null }
    case 'type':
      return { ...query, kind: null }
    case 'favorites':
      return { ...query, favoritesOnly: false }
    case 'range':
      return { ...query, from: null, to: null }
  }
}

/** Every filter back to default; keeps the sort order, the open image and the gallery tab. */
export const clearImageFilters = (query: ImageQuery): ImageQuery => ({
  ...DEFAULT_IMAGE_QUERY,
  sort: query.sort,
  image: query.image,
  scope: query.scope,
})

/** Number of active filters (everything except `sort`, `image` and `scope`), for "Filters (n)". */
export const activeImageFilterCount = (query: ImageQuery): number =>
  getImageChips(query).length

/** The query that drives list requests: the open image is not a filter (the tab is). */
export const imageListQuery = (query: ImageQuery): ImageQuery =>
  query.image === null ? query : { ...query, image: null }

// ------------------------------------------------------------------------------- list request

/** Query parameters of `GET /api/images` (snake_case, as the server reads them). */
export type ImageListParams = {
  q?: string
  favorite?: boolean
  model?: string
  kind?: ImageKind
  /** Unix seconds, inclusive. */
  from?: number
  to?: number
  sort: ImageSort
  cursor?: string
  limit: number
}

const DAY_SECONDS = 86_400

/** Start of a `YYYY-MM-DD` day in UTC, in unix seconds (`undefined` for a bad date). */
function dayStart(day: string | null): number | undefined {
  if (!day) return undefined
  const ms = Date.parse(`${day}T00:00:00.000Z`)
  return Number.isNaN(ms) ? undefined : Math.floor(ms / 1000)
}

/** Page size: whole number clamped to 1..60; anything that is not a number gives the default. */
export function clampImageLimit(limit: number | undefined): number {
  if (limit === undefined || !Number.isFinite(limit)) return IMAGE_PAGE_SIZE
  return Math.min(IMAGE_PAGE_MAX, Math.max(1, Math.floor(limit)))
}

/**
 * The request parameters of a library query. Empty filters are left out; a custom date range
 * covers whole UTC days (`to` is the last second of its day).
 */
export function buildImageListParams(
  query: ImageQuery,
  opts: { cursor?: string | null; limit?: number } = {}
): ImageListParams {
  const params: ImageListParams = {
    sort: query.sort,
    limit: clampImageLimit(opts.limit),
  }
  const q = query.q.trim().slice(0, IMAGE_MAX_Q_LENGTH)
  if (q) params.q = q
  if (query.favoritesOnly) params.favorite = true
  if (query.model) params.model = query.model
  if (query.kind) params.kind = query.kind
  const from = dayStart(query.from)
  const to = dayStart(query.to)
  if (from !== undefined && to !== undefined && from <= to) {
    params.from = from
    params.to = to + DAY_SECONDS - 1
  }
  if (opts.cursor) params.cursor = opts.cursor
  return params
}

// ------------------------------------------------------------------------------ time ranges

export const RANGE_PRESETS = ['all', '7d', '30d'] as const
export type RangePreset = (typeof RANGE_PRESETS)[number]

const PRESET_DAYS: Record<Exclude<RangePreset, 'all'>, number> = {
  '7d': 7,
  '30d': 30,
}

const dayOf = (ms: number): string => new Date(ms).toISOString().slice(0, 10)

/** The inclusive UTC day range of a preset ("last 7 days" = today and the six days before). */
export function rangeForPreset(
  preset: RangePreset,
  now: number
): { from: string | null; to: string | null } {
  if (preset === 'all') return { from: null, to: null }
  const days = PRESET_DAYS[preset]
  return {
    from: dayOf(now - (days - 1) * DAY_SECONDS * 1000),
    to: dayOf(now),
  }
}

/** The preset a query's range equals, `custom` for any other range (e.g. a shared link). */
export function rangePresetOf(
  query: Pick<ImageQuery, 'from' | 'to'>,
  now: number
): RangePreset | 'custom' {
  if (!query.from || !query.to) return 'all'
  const match = RANGE_PRESETS.find((preset) => {
    const range = rangeForPreset(preset, now)
    return range.from === query.from && range.to === query.to
  })
  return match ?? 'custom'
}

// -------------------------------------------------------------------------- gallery scoping

/**
 * My images lists generated and edited images only: an upload is a source for edits (a root on
 * the canvas), not something the user made.
 */
export const withoutUploads = (
  images: readonly GeneratedImage[]
): GeneratedImage[] => images.filter((img) => img.kind !== 'upload')

/**
 * The query a tab actually sends. The showcase only searches; the filters of My images never
 * leak into it (and an upload filter is dropped: uploads are not listed).
 */
export function galleryLibraryQuery(query: ImageQuery): ImageQuery {
  const base = imageListQuery(query)
  if (base.scope === 'showcase') {
    return { ...DEFAULT_IMAGE_QUERY, q: base.q, scope: 'showcase' }
  }
  return base.kind === 'upload' ? { ...base, kind: null } : base
}
