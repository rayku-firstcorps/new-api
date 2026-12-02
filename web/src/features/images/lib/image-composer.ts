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
import type { ImageParamErrors, ImageParamField } from './images'

/**
 * Small pure helpers of the composer (prompt box, idempotency key). DOM-free; user-facing text
 * lives with the components.
 */

/**
 * DOM contract between the composer components and the hooks (which hold no refs): the panel's
 * wrapper has `id=COMPOSER_ROOT_ID` and each focusable field carries
 * `data-composer-field="{ImageParamField}"`.
 */
export const COMPOSER_ROOT_ID = 'image-composer'
export const COMPOSER_FIELD_ATTR = 'data-composer-field'

/** Visual order of the composer fields: the first invalid one receives focus. */
export const COMPOSER_FIELD_ORDER: readonly ImageParamField[] = [
  'sourceRef',
  'prompt',
  'model',
  'size',
  'quality',
  'count',
]

export function firstInvalidField(
  errors: ImageParamErrors
): ImageParamField | null {
  return COMPOSER_FIELD_ORDER.find((f) => errors[f] !== undefined) ?? null
}

export type CounterState = 'ok' | 'near' | 'over'

/** Prompt counter: from 80% of the limit it is `near` (and shown), above the limit `over`. */
export function counterState(length: number, max: number): CounterState {
  if (length > max) return 'over'
  return max > 0 && length >= max * 0.8 ? 'near' : 'ok'
}

/**
 * Height of the auto-growing prompt box: the content height, but between `minRows` and `maxRows`
 * lines. `scroll` is true once the content is taller than the maximum.
 */
export function autoGrowHeight(opts: {
  scrollHeight: number
  lineHeight: number
  /** Vertical padding + borders. */
  chrome: number
  minRows?: number
  maxRows?: number
}): { height: number; scroll: boolean } {
  const { scrollHeight, lineHeight, chrome, minRows = 2, maxRows = 6 } = opts
  const min = lineHeight * minRows + chrome
  const max = lineHeight * maxRows + chrome
  return {
    height: Math.round(Math.min(max, Math.max(min, scrollHeight))),
    scroll: scrollHeight > max,
  }
}

/** `crypto.randomUUID()` with a `getRandomValues` v4 fallback for non-secure contexts. */
export function newIdempotencyKey(): string {
  if (typeof crypto.randomUUID === 'function') return crypto.randomUUID()
  const b = crypto.getRandomValues(new Uint8Array(16))
  b[6] = (b[6] & 0x0f) | 0x40
  b[8] = (b[8] & 0x3f) | 0x80
  const h = Array.from(b, (x) => x.toString(16).padStart(2, '0')).join('')
  return `${h.slice(0, 8)}-${h.slice(8, 12)}-${h.slice(12, 16)}-${h.slice(16, 20)}-${h.slice(20)}`
}
