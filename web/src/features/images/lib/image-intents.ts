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
import { IMAGES_PATHS } from '../constants'
import { isImageRef } from './ids'

/**
 * Arrival intents of the studio page (`/images`): the gallery page hands an image over with
 * `?edit=<ref>` ("Edit on canvas") or `?use=<ref>` ("Use this prompt"). Only an image reference
 * ever travels in the URL, never a prompt. Pure and DOM-free.
 */

export type ImageIntentKind = 'edit' | 'use'
export type ImageIntent = { kind: ImageIntentKind; id: string }

/** Query keys of the intents, in priority order (`edit` wins when both are present). */
export const IMAGE_INTENT_KEYS: readonly ImageIntentKind[] = ['edit', 'use']

/**
 * The intent in a parsed search object, or `null`. The value must be a well-formed image
 * reference; anything else (a prompt, a path, markup, an empty value, an array) is ignored.
 */
export function parseImageIntent(
  search: Partial<Record<ImageIntentKind, unknown>>
): ImageIntent | null {
  for (const kind of IMAGE_INTENT_KEYS) {
    const id = search[kind]
    if (isImageRef(id)) return { kind, id }
  }
  return null
}

/** True when the search carries an intent key at all (valid or not): it is removed once handled. */
export function hasImageIntentParams(
  search: Partial<Record<ImageIntentKind, unknown>>
): boolean {
  return IMAGE_INTENT_KEYS.some((k) => search[k] !== undefined)
}

/** The search object for a `<Link to='/images'>`, or `null` for an invalid id. */
export function imageIntentSearch(
  kind: ImageIntentKind,
  id: string
): Partial<Record<ImageIntentKind, string>> | null {
  return isImageRef(id) ? { [kind]: id } : null
}

/** `/images?edit=<ref>` / `/images?use=<ref>` for a valid reference, else `null`. */
export function imageIntentHref(
  kind: ImageIntentKind,
  id: string
): string | null {
  if (!isImageRef(id)) return null
  return `${IMAGES_PATHS.studio}?${kind}=${encodeURIComponent(id)}`
}
