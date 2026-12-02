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
const MAX_URL_LENGTH = 2048
/** Largest pixel edge accepted for a template image (matches the studio's size limits). */
export const MAX_TEMPLATE_DIMENSION = 16384
export const MAX_PREVIEW_URLS = 4

/**
 * Whether an address may be stored for a template image: a same-site path (`/image-samples/x.webp`)
 * or an `https:` URL without credentials. Protocol-relative (`//host`), backslashes, control
 * characters, spaces, `javascript:` / `data:` and plain `http:` are all rejected.
 */
export function isSafeImageHref(value: string): boolean {
  if (value === '' || value.length > MAX_URL_LENGTH) return false
  for (let i = 0; i < value.length; i++) {
    const code = value.charCodeAt(i)
    if (code <= 0x20 || code === 0x7f || code === 0x5c) return false
  }
  if (value.startsWith('/')) return !value.startsWith('//')
  let parsed: URL
  try {
    parsed = new URL(value)
  } catch {
    return false
  }
  return parsed.protocol === 'https:' && !parsed.username && !parsed.password
}

/** `''` means "not set" (`null`); anything else must be a whole number in range, else `undefined`. */
export function parseDimension(text: string): number | null | undefined {
  const trimmed = text.trim()
  if (trimmed === '') return null
  if (!/^\d{1,5}$/.test(trimmed)) return undefined
  const value = Number(trimmed)
  return value >= 1 && value <= MAX_TEMPLATE_DIMENSION ? value : undefined
}

/** Non-empty trimmed lines, without duplicates. */
export function splitUrlLines(text: string): string[] {
  const lines = text
    .split('\n')
    .map((line) => line.trim())
    .filter(Boolean)
  return [...new Set(lines)]
}

/** Why a preview URL list is invalid (`'count'` or `'url'`), or `null` when it is fine. */
export function previewUrlsProblem(text: string): 'count' | 'url' | null {
  const urls = splitUrlLines(text)
  if (urls.length > MAX_PREVIEW_URLS) return 'count'
  return urls.every(isSafeImageHref) ? null : 'url'
}
