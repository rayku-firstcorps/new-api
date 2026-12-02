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
/** Formats an uploaded source image may have (decided by magic bytes, never by name or type). */
export type ImageUploadMime = 'image/png' | 'image/jpeg' | 'image/webp'

export const IMAGE_UPLOAD_MIMES: readonly ImageUploadMime[] = [
  'image/png',
  'image/jpeg',
  'image/webp',
]

/** Bytes needed to recognise every accepted format (WebP needs 12). */
export const IMAGE_SNIFF_BYTES = 12

export type ImageUploadError = 'source_type' | 'source_too_large'

const startsWith = (
  head: Uint8Array,
  bytes: readonly number[],
  at = 0
): boolean =>
  head.length >= at + bytes.length && bytes.every((b, i) => head[at + i] === b)

/**
 * The image format of a file from its first bytes (PNG, JPEG, WebP). Never trusts a file name or
 * a declared type, and never accepts SVG.
 */
export function sniffImageMime(head: Uint8Array): ImageUploadMime | null {
  if (startsWith(head, [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a])) {
    return 'image/png'
  }
  if (startsWith(head, [0xff, 0xd8, 0xff])) return 'image/jpeg'
  // "RIFF" size "WEBP"
  if (
    startsWith(head, [0x52, 0x49, 0x46, 0x46]) &&
    startsWith(head, [0x57, 0x45, 0x42, 0x50], 8)
  ) {
    return 'image/webp'
  }
  return null
}

/**
 * Checks an upload by its magic bytes and size before it is sent (type first, then size). The
 * server checks again; this only saves a round trip.
 */
export function validateImageUpload(args: {
  head: Uint8Array
  bytes: number
  maxBytes: number
}):
  | { ok: true; mime: ImageUploadMime }
  | { ok: false; error: ImageUploadError } {
  const mime = sniffImageMime(args.head)
  if (mime === null || !(args.bytes > 0)) {
    return { ok: false, error: 'source_type' }
  }
  if (args.bytes > args.maxBytes) {
    return { ok: false, error: 'source_too_large' }
  }
  return { ok: true, mime }
}

/**
 * A file name for display only: control and bidi-override characters removed, whitespace
 * collapsed and shortened in the middle so the extension stays visible. Untrusted text: render it
 * as a text node, never in `href`, `src` or `style`.
 */
export function displayFileName(name: string, maxChars = 40): string {
  const clean = name
    // eslint-disable-next-line no-control-regex
    .replaceAll(/[\u0000-\u001f\u007f-\u009f​-‏‪-‮⁦-⁩]/g, ' ')
    .replaceAll(/\s+/g, ' ')
    .trim()
  const chars = [...clean]
  if (chars.length <= maxChars) return clean
  const tail = Math.min(10, Math.floor(maxChars / 3))
  return `${chars.slice(0, maxChars - tail - 1).join('')}…${chars.slice(-tail).join('')}`
}
