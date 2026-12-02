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
import { z } from 'zod'

import { IMAGE_KINDS, IMAGE_MAX_Q_LENGTH } from '../constants'
import type { ImageQuery } from '../types'
import { isImageRef } from './ids'
import { DEFAULT_IMAGE_QUERY } from './image-gallery'

/**
 * Typed URL state of the two image pages. The router parses the query string (so `q=2024`
 * arrives as a number); every field is validated here and a bad value is dropped, never an error.
 * A prompt never enters the URL: `q` (the gallery search) is the only free text, and the studio
 * only ever receives image references.
 */

const SAFE_MODEL_RE = /^[A-Za-z0-9][A-Za-z0-9._:/-]{0,79}$/
const DATE_RE = /^\d{4}-\d{2}-\d{2}$/

function isRealDate(value: string): boolean {
  if (!DATE_RE.test(value)) return false
  const ms = Date.parse(`${value}T00:00:00.000Z`)
  return !Number.isNaN(ms) && new Date(ms).toISOString().slice(0, 10) === value
}

const imageRef = z.string().refine(isImageRef).optional().catch(undefined)

const searchText = z
  .union([z.string(), z.number()])
  .transform((v) => [...String(v).trim()].slice(0, IMAGE_MAX_Q_LENGTH).join(''))
  .transform((v) => (v === '' ? undefined : v))
  .optional()
  .catch(undefined)

const modelId = z
  .union([z.string(), z.number()])
  .transform(String)
  .refine((v) => SAFE_MODEL_RE.test(v))
  .optional()
  .catch(undefined)

const day = z.string().refine(isRealDate).optional().catch(undefined)

/** `/images`: the studio. `edit` / `use` are one-shot intents from the gallery. */
export const studioSearchSchema = z.object({
  image: imageRef,
  edit: imageRef,
  use: imageRef,
})

/** `/images/gallery`: tab, the open image and the filters (defaults are never written). */
export const gallerySearchSchema = z.object({
  tab: z.literal('mine').optional().catch(undefined),
  image: imageRef,
  q: searchText,
  model: modelId,
  kind: z.enum(IMAGE_KINDS).optional().catch(undefined),
  fav: z.literal(true).optional().catch(undefined),
  from: day,
  to: day,
  sort: z.literal('oldest').optional().catch(undefined),
})

export type StudioSearch = z.infer<typeof studioSearchSchema>
export type GallerySearch = z.infer<typeof gallerySearchSchema>

/** The gallery query a (validated) search describes. A date range needs both ends in order. */
export function queryFromSearch(search: GallerySearch): ImageQuery {
  const hasRange = Boolean(search.from && search.to && search.from <= search.to)
  return {
    ...DEFAULT_IMAGE_QUERY,
    q: search.q ?? '',
    model: search.model ?? null,
    kind: search.kind ?? null,
    favoritesOnly: search.fav === true,
    from: hasRange ? (search.from ?? null) : null,
    to: hasRange ? (search.to ?? null) : null,
    sort: search.sort === 'oldest' ? 'oldest' : 'newest',
    image: search.image ?? null,
    scope: search.tab === 'mine' ? 'mine' : 'showcase',
  }
}

/** The search object for a query: defaults are left out so the URL stays short. */
export function searchFromQuery(query: ImageQuery): GallerySearch {
  const q = query.q.trim().slice(0, IMAGE_MAX_Q_LENGTH)
  const hasRange = Boolean(query.from && query.to)
  return {
    tab: query.scope === 'mine' ? 'mine' : undefined,
    image: query.image && isImageRef(query.image) ? query.image : undefined,
    q: q || undefined,
    model: query.model ?? undefined,
    kind: query.kind ?? undefined,
    fav: query.favoritesOnly ? true : undefined,
    from: hasRange ? (query.from ?? undefined) : undefined,
    to: hasRange ? (query.to ?? undefined) : undefined,
    sort: query.sort === 'oldest' ? 'oldest' : undefined,
  }
}

/**
 * True when the raw query string carries an `image` parameter that is not a well-formed image
 * reference. The router drops such a value from the parsed search, but the address bar keeps it,
 * so the gallery rewrites the URL (`replace`) once.
 */
export function hasInvalidImageParam(searchStr: string): boolean {
  const values = new URLSearchParams(searchStr).getAll('image')
  return values.length > 0 && !(values.length === 1 && isImageRef(values[0]))
}
