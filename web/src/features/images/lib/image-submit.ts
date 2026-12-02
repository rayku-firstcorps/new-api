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
import { getServerErrorStatus } from '@/lib/server-error-message'

import { imageErrorCode } from './errors'

/**
 * Submitting a job: when the idempotency key is reused and how a failed submit is classified.
 * Keys live in memory only (never storage, URL or console).
 */

export type IdempotencyState = { signature: string; key: string } | null

/**
 * The key for the next submit. The previous key is reused only while the request is the same
 * (same params signature), which is what makes a network retry safe: the server answers with the
 * job it already created instead of billing twice. Any other request gets a new key.
 */
export function resolveIdempotencyKey(
  previous: IdempotencyState,
  signature: string,
  makeKey: () => string
): { signature: string; key: string } {
  if (previous && previous.signature === signature) return previous
  return { signature, key: makeKey() }
}

/**
 * Whether the key must survive a failed submit. Only when the outcome is unknown (no response at
 * all, a timeout or a server error): the job may exist, so the retry must carry the same key.
 * A definite answer (4xx) means nothing was created, so the next attempt starts fresh.
 */
export function keepIdempotencyKey(error: unknown): boolean {
  const status = getServerErrorStatus(error)
  return status === undefined || status === 408 || status >= 500
}

export type SubmitFailure =
  | 'quota'
  | 'busy'
  | 'limit'
  | 'conflict'
  | 'invalid'
  | 'unavailable'
  | 'unpriced'
  | 'not_configured'
  | 'network'
  | 'unknown'

const FAILURE_BY_CODE: Partial<Record<string, SubmitFailure>> = {
  IMAGE_QUOTA_INSUFFICIENT: 'quota',
  IMAGE_BUSY: 'busy',
  IMAGE_LIMIT: 'limit',
  IMAGE_CONFLICT: 'conflict',
  IMAGE_INVALID: 'invalid',
  IMAGE_NOT_FOUND: 'invalid',
  IMAGE_MODULE_DISABLED: 'unavailable',
  IMAGE_MODEL_UNPRICED: 'unpriced',
  IMAGE_GROUP_NOT_CONFIGURED: 'not_configured',
}

/** What went wrong with a submit, from the `IMAGE_*` code first and the HTTP status second. */
export function submitFailureOf(error: unknown): SubmitFailure {
  const code = imageErrorCode(error)
  if (code) return FAILURE_BY_CODE[code] ?? 'unknown'
  if (getServerErrorStatus(error) === undefined) return 'network'
  return 'unknown'
}
