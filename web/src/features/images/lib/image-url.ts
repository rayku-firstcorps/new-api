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
import { IMAGE_FORMATS } from '../constants'
import type { GeneratedImage } from '../types'
import { isImageId } from './ids'

/**
 * How an image address may be shown:
 * - `direct`: a same-site showcase file (`/image-samples/{name}.webp`) or an https address whose
 *   host is exactly one of the configured showcase hosts. A plain `<img src>` is fine.
 * - `private`: one of our own files (`/api/images/{id}/file|thumb`). It needs the session's Bearer
 *   token, which an `<img>` cannot send, so it is fetched as a blob (see `SafeImage`).
 * - `blocked`: everything else. Nothing is requested.
 */
export type ImageSrcKind = 'direct' | 'private' | 'blocked'

const SAMPLE_PATH_RE = /^\/image-samples\/[a-z0-9-]+\.webp$/
const PRIVATE_PATH_RE = /^\/api\/images\/(img_[a-z0-9]{20})\/(file|thumb)$/

export function classifyImageSrc(
  src: unknown,
  showcaseHosts: readonly string[]
): ImageSrcKind {
  if (typeof src !== 'string' || src === '') return 'blocked'
  // Control characters, spaces and backslashes never occur in an address we hand out.
  for (let i = 0; i < src.length; i++) {
    const c = src.charCodeAt(i)
    if (c <= 0x20 || c === 0x7f || c === 0x5c) return 'blocked'
  }
  if (SAMPLE_PATH_RE.test(src)) return 'direct'
  if (PRIVATE_PATH_RE.test(src)) return 'private'
  let parsed: URL
  try {
    parsed = new URL(src)
  } catch {
    return 'blocked'
  }
  if (
    parsed.protocol !== 'https:' ||
    parsed.username ||
    parsed.password ||
    parsed.port
  ) {
    return 'blocked'
  }
  const host = parsed.hostname.toLowerCase()
  return showcaseHosts.some((h) => h.toLowerCase() === host)
    ? 'direct'
    : 'blocked'
}

export const isAllowedImageUrl = (
  src: unknown,
  showcaseHosts: readonly string[]
): boolean => classifyImageSrc(src, showcaseHosts) !== 'blocked'

/** `/api/images/{id}/file` (or `/thumb`) for a user image id, else `null`. */
export function privateImagePath(
  id: string,
  variant: 'file' | 'thumb'
): string | null {
  return isImageId(id) ? `/api/images/${id}/${variant}` : null
}

/**
 * `image-{publicId}.{ext}`. Never contains the prompt, an address or any other free text
 * (the brand is runtime configuration, so no brand prefix).
 */
export function imageFileName(
  image: Pick<GeneratedImage, 'id' | 'format'>
): string {
  const ext = IMAGE_FORMATS.includes(image.format) ? image.format : 'png'
  return `image-${image.id.replaceAll(/[^a-z0-9_]/g, '')}.${ext}`
}
