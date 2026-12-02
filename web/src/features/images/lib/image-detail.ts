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
import type { GeneratedImage, ImageParams } from '../types'

/**
 * Pure helpers of the image detail dialog and its "Use the API" block. DOM-free and string-free
 * (user-facing text lives with the components).
 */

// ------------------------------------------------------------------------------- navigation

export type ImageNeighbours = {
  /** 1-based position in `images`, or `null` when `id` is not in the list. */
  position: number | null
  total: number
  prevId: string | null
  nextId: string | null
}

/** Previous / next image ids within the loaded list (no wrap-around). */
export function imageNeighbours(
  images: readonly Pick<GeneratedImage, 'id'>[],
  id: string
): ImageNeighbours {
  const i = images.findIndex((img) => img.id === id)
  if (i === -1) {
    return { position: null, total: images.length, prevId: null, nextId: null }
  }
  return {
    position: i + 1,
    total: images.length,
    prevId: images[i - 1]?.id ?? null,
    nextId: images[i + 1]?.id ?? null,
  }
}

export type DetailOrigin = 'gallery' | 'canvas'

/**
 * The list the detail dialog walks with prev / next: the one it was opened from (the gallery
 * tab's loaded images, or the canvas order). When `id` is not in that list but is in the other (a
 * shared `?image=` link, or a list that changed underneath), the other list wins. Falls back to
 * the origin's list.
 */
export function detailList<T extends Pick<GeneratedImage, 'id'>>(
  origin: DetailOrigin,
  id: string | null,
  gallery: readonly T[],
  canvas: readonly T[]
): readonly T[] {
  const [first, second] =
    origin === 'canvas' ? [canvas, gallery] : [gallery, canvas]
  if (id === null || first.some((i) => i.id === id)) return first
  return second.some((i) => i.id === id) ? second : first
}

/**
 * The images made by the same job as `image`, ordered by creation time, including `image` itself.
 * Empty when the image has no job or the job has only one image in the list.
 */
export function sameJobImages(
  images: readonly GeneratedImage[],
  image: Pick<GeneratedImage, 'id' | 'jobId'>
): GeneratedImage[] {
  if (image.jobId === null) return []
  const group = images.filter((img) => img.jobId === image.jobId)
  if (group.length < 2) return []
  return [...group].sort(
    (a, b) =>
      Date.parse(a.createdAt) - Date.parse(b.createdAt) ||
      (a.id < b.id ? -1 : 1)
  )
}

// -------------------------------------------------------------------------------------- curl

export type ImageCurlInput = {
  /** The gateway address, e.g. `https://api.example.com`. */
  baseUrl: string
  /** Shown instead of a real key, e.g. `$API_KEY`. */
  apiKeyPlaceholder: string
  model: string
  size: string
  quality: string
  count: number
  /** A fixed example, never the user's draft. */
  prompt: string
}

/** Escapes text for use inside a single-quoted shell string. */
const shellSingleQuote = (text: string): string =>
  text.replaceAll("'", String.raw`'\''`)

/**
 * OpenAI-protocol `POST {baseUrl}/v1/images/generations` as a curl command (params `model`,
 * `prompt`, `n`, `size`, `quality`). `n` is clamped to a whole number of at least 1 and an empty
 * size or quality is left out. `response_format` is never sent. The key is only the placeholder.
 */
export function buildImageCurl(input: ImageCurlInput): string {
  const n = Math.max(
    1,
    Number.isFinite(input.count) ? Math.floor(input.count) : 1
  )
  const fields: [string, string][] = [
    ['model', JSON.stringify(input.model)],
    ['prompt', JSON.stringify(input.prompt)],
    ['n', String(n)],
  ]
  if (input.size) fields.push(['size', JSON.stringify(input.size)])
  if (input.quality) fields.push(['quality', JSON.stringify(input.quality)])
  const body = fields.map(([k, v]) => `    "${k}": ${v}`).join(',\n')
  const base = input.baseUrl.replace(/\/+$/, '').replace(/\/v1$/, '')
  return [
    `curl ${base}/v1/images/generations \\`,
    `  -H "Content-Type: application/json" \\`,
    `  -H "Authorization: Bearer ${input.apiKeyPlaceholder}" \\`,
    `  -d '{`,
    shellSingleQuote(body),
    `  }'`,
  ].join('\n')
}

// ------------------------------------------------------------------------------ linked sources

/** Most "Linked from" entries the detail row lists; the rest is a "+N more" note. */
export const LINKED_SOURCES_VISIBLE = 8

export type LinkedSource = {
  id: string
  /** In the list the popup walks: the entry can navigate to it. */
  loaded: boolean
}

export type LinkedSources = {
  /** At most `LINKED_SOURCES_VISIBLE`, in the image's own order, without repeats. */
  items: LinkedSource[]
  /** How many more there are beyond the cap. */
  hidden: number
}

/**
 * The images `image` is linked from, for the "Linked from" row (an edit has its source images; a
 * plain generation has none, and the row is left out). `loaded` says whether the popup can walk
 * to the source (it is in `images`); otherwise the row shows plain "Image not in this view" text.
 */
export function linkedSources(
  image: Pick<GeneratedImage, 'sourceImageIds'>,
  images: readonly Pick<GeneratedImage, 'id'>[],
  max = LINKED_SOURCES_VISIBLE
): LinkedSources {
  const loaded = new Set(images.map((i) => i.id))
  const ids = [...new Set(image.sourceImageIds)]
  return {
    items: ids.slice(0, max).map((id) => ({ id, loaded: loaded.has(id) })),
    hidden: Math.max(0, ids.length - max),
  }
}

/**
 * What "Use this prompt" puts into the composer. Showcase images were made elsewhere, so only
 * their prompt is reusable (the current model stays). The count is always 1.
 */
export function reusePatch(
  image: Pick<
    GeneratedImage,
    'sample' | 'prompt' | 'model' | 'size' | 'quality'
  >
): Partial<ImageParams> {
  if (image.sample) return { prompt: image.prompt }
  return {
    prompt: image.prompt,
    model: image.model,
    size: image.size,
    quality: image.quality,
    count: 1,
  }
}
