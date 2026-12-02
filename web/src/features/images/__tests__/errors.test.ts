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
  getServerErrorMessage,
  getServerErrorMessageKey,
} from '@/lib/server-error-message'

import { IMAGE_ERROR_CODES } from '../constants'
import {
  canvasConflictOf,
  imageErrorCode,
  isModuleUnavailable,
  linkErrorOf,
} from '../lib/errors'

function axiosError(status: number, data: unknown): AxiosError {
  const error = new AxiosError('failed')
  error.response = {
    status,
    data,
    statusText: '',
    headers: {},
    config: {} as never,
  }
  return error
}

describe('imageErrorCode', () => {
  it('reads the top-level code of a failed response, also through a cause chain', () => {
    expect(
      imageErrorCode(
        axiosError(409, { success: false, code: 'IMAGE_CONFLICT' })
      )
    ).toBe('IMAGE_CONFLICT')
    const wrapped = new Error('wrapped', {
      cause: axiosError(403, { code: 'IMAGE_QUOTA_INSUFFICIENT' }),
    })
    expect(imageErrorCode(wrapped)).toBe('IMAGE_QUOTA_INSUFFICIENT')
  })

  it('ignores other codes, other shapes and a code that is not a string', () => {
    expect(
      imageErrorCode(axiosError(400, { code: 'AUTH_SESSION_LIMIT' }))
    ).toBeNull()
    expect(imageErrorCode(axiosError(400, { code: 7 }))).toBeNull()
    expect(imageErrorCode(new Error('x'))).toBeNull()
    expect(imageErrorCode(null)).toBeNull()
  })
})

describe('linkErrorOf', () => {
  it('maps each IMAGE_LINK_* code to its lineage rule', () => {
    const rule = (code: string) => linkErrorOf(axiosError(422, { code }))
    expect(rule('IMAGE_LINK_SELF')).toBe('link_self')
    expect(rule('IMAGE_LINK_DUPLICATE')).toBe('link_exists')
    expect(rule('IMAGE_LINK_CYCLE')).toBe('link_cycle')
    expect(rule('IMAGE_LINK_LIMIT')).toBe('link_limit')
    expect(rule('IMAGE_LINK_UNKNOWN')).toBe('link_missing')
    expect(rule('IMAGE_BUSY')).toBeNull()
  })
})

describe('isModuleUnavailable', () => {
  it('is true for a switched-off module, a 403 and a 404, false for other failures', () => {
    expect(
      isModuleUnavailable(axiosError(404, { code: 'IMAGE_MODULE_DISABLED' }))
    ).toBe(true)
    expect(isModuleUnavailable(axiosError(403, {}))).toBe(true)
    expect(isModuleUnavailable(axiosError(404, {}))).toBe(true)
    expect(isModuleUnavailable(axiosError(500, {}))).toBe(false)
    expect(isModuleUnavailable(new Error('network'))).toBe(false)
  })
})

describe('canvasConflictOf', () => {
  const summary = {
    id: 'cnv_abcdefghij0123456789',
    name: 'Mine',
    item_count: 2,
    cover_image_ref: null,
    created_at: 1_780_000_000,
    updated_at: 1_780_000_100,
    last_opened_at: 1_780_000_100,
    version: 4,
  }

  it('returns the server version of the canvas carried by an IMAGE_CONFLICT', () => {
    const error = axiosError(409, {
      success: false,
      code: 'IMAGE_CONFLICT',
      current: summary,
    })
    expect(canvasConflictOf(error)).toMatchObject({
      id: summary.id,
      version: 4,
      itemCount: 2,
    })
  })

  it('is null for another code, a missing or a malformed current version', () => {
    expect(
      canvasConflictOf(axiosError(409, { code: 'IMAGE_CONFLICT' }))
    ).toBeNull()
    expect(
      canvasConflictOf(
        axiosError(409, { code: 'IMAGE_CONFLICT', current: { id: 'x' } })
      )
    ).toBeNull()
    expect(
      canvasConflictOf(
        axiosError(422, { code: 'IMAGE_INVALID', current: summary })
      )
    ).toBeNull()
  })
})

describe('server error message keys', () => {
  it('has a translatable English message for the codes whose wording the client owns', () => {
    for (const code of [
      'IMAGE_QUOTA_INSUFFICIENT',
      'IMAGE_ALREADY_RUNNING',
      'IMAGE_BUSY',
      'IMAGE_MODULE_DISABLED',
    ]) {
      expect(getServerErrorMessageKey({ code }), code).toBeTruthy()
      expect(
        getServerErrorMessage({ response: { data: { code } } })
      ).toBeTruthy()
    }
  })

  it('lets the server message through for the codes it words itself, with its parameters', () => {
    const error = axiosError(422, {
      success: false,
      code: 'IMAGE_LINK_LIMIT',
      message_key: 'An image can have at most {{count}} source images',
      message_params: { count: 8 },
    })
    expect(getServerErrorMessageKey(error)).toBeNull()
    expect(getServerErrorMessage(error)).toContain('8')
  })

  it('knows every code the images API can answer with', () => {
    expect(IMAGE_ERROR_CODES).toContain('IMAGE_INVALID')
    expect(IMAGE_ERROR_CODES).toContain('IMAGE_STORAGE_UNAVAILABLE')
    expect(new Set(IMAGE_ERROR_CODES).size).toBe(IMAGE_ERROR_CODES.length)
  })
})
