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
import { AxiosError } from 'axios'
import { describe, expect, it } from 'vitest'

import {
  keepIdempotencyKey,
  resolveIdempotencyKey,
  submitFailureOf,
} from '../lib/image-submit'

function httpError(status: number, code?: string) {
  const error = new AxiosError('failed')
  error.response = {
    status,
    data: { success: false, ...(code ? { code } : {}) },
    statusText: '',
    headers: {},
    config: {} as never,
  }
  return error
}

describe('resolveIdempotencyKey', () => {
  it('keeps the key while the request signature is the same', () => {
    const first = resolveIdempotencyKey(null, 'a', () => 'k1')
    expect(resolveIdempotencyKey(first, 'a', () => 'k2').key).toBe('k1')
  })

  it('creates a new key when the request changed', () => {
    const first = resolveIdempotencyKey(null, 'a', () => 'k1')
    expect(resolveIdempotencyKey(first, 'b', () => 'k2')).toEqual({
      signature: 'b',
      key: 'k2',
    })
  })
})

describe('keepIdempotencyKey', () => {
  it.each([
    ['no answer at all (network error)', new AxiosError('Network Error'), true],
    ['a gateway timeout', httpError(504), true],
    ['a server error', httpError(500), true],
    ['a request timeout', httpError(408), true],
    ['a validation error', httpError(400, 'IMAGE_INVALID'), false],
    ['insufficient credits', httpError(403, 'IMAGE_QUOTA_INSUFFICIENT'), false],
    ['rate limiting', httpError(429, 'IMAGE_BUSY'), false],
  ])('after %s the key survival is %s', (_name, error, keep) => {
    expect(keepIdempotencyKey(error)).toBe(keep)
  })
})

describe('submitFailureOf', () => {
  it.each([
    [
      'IMAGE_QUOTA_INSUFFICIENT',
      httpError(403, 'IMAGE_QUOTA_INSUFFICIENT'),
      'quota',
    ],
    ['IMAGE_BUSY', httpError(429, 'IMAGE_BUSY'), 'busy'],
    ['IMAGE_LIMIT', httpError(422, 'IMAGE_LIMIT'), 'limit'],
    ['IMAGE_CONFLICT', httpError(409, 'IMAGE_CONFLICT'), 'conflict'],
    ['IMAGE_INVALID', httpError(400, 'IMAGE_INVALID'), 'invalid'],
    [
      'IMAGE_MODULE_DISABLED',
      httpError(403, 'IMAGE_MODULE_DISABLED'),
      'unavailable',
    ],
    [
      'IMAGE_MODEL_UNPRICED',
      httpError(422, 'IMAGE_MODEL_UNPRICED'),
      'unpriced',
    ],
    ['a server error without a code', httpError(500), 'unknown'],
    ['no answer at all', new AxiosError('Network Error'), 'network'],
  ])('classifies %s', (_name, error, expected) => {
    expect(submitFailureOf(error)).toBe(expected)
  })
})
