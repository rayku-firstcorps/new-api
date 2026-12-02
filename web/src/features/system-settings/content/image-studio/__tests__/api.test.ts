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
import { afterEach, describe, expect, test, vi } from 'vitest'

import { api } from '@/lib/api'

import {
  getImageStorageStatus,
  getUnpricedImageModels,
  testImageStorage,
} from '../api'

afterEach(() => vi.restoreAllMocks())

describe('getImageStorageStatus', () => {
  test('reads the driver and whether the write-only secret is set', async () => {
    const get = vi.spyOn(api, 'get').mockResolvedValue({
      data: {
        success: true,
        data: { storage_driver: 's3', s3_secret_configured: true },
      },
    })
    await expect(getImageStorageStatus()).resolves.toEqual({
      storage_driver: 's3',
      s3_secret_configured: true,
    })
    expect(get).toHaveBeenCalledWith('/api/admin/images/storage')
  })

  test('a failed response throws instead of reporting "not configured"', async () => {
    vi.spyOn(api, 'get').mockResolvedValue({
      data: { success: false, message: 'forbidden' },
    })
    await expect(getImageStorageStatus()).rejects.toThrow()
  })
})

describe('getUnpricedImageModels', () => {
  test('reads the saved models the relay would refuse for lack of a price', async () => {
    const get = vi.spyOn(api, 'get').mockResolvedValue({
      data: { success: true, data: { models: ['gpt-image-x'] } },
    })
    await expect(getUnpricedImageModels()).resolves.toEqual(['gpt-image-x'])
    expect(get).toHaveBeenCalledWith('/api/admin/images/unpriced-models')
  })

  test('a failed response throws instead of reporting every model as priced', async () => {
    vi.spyOn(api, 'get').mockResolvedValue({
      data: { success: false, message: 'forbidden' },
    })
    await expect(getUnpricedImageModels()).rejects.toThrow()
  })
})

describe('testImageStorage', () => {
  function respond(data: unknown) {
    return vi.spyOn(api, 'post').mockResolvedValue({ data })
  }

  test('a passing probe is ok and sends no body', async () => {
    const post = respond({ success: true, data: { ok: true } })
    await expect(testImageStorage()).resolves.toEqual({ ok: true })
    expect(post).toHaveBeenCalledWith(
      '/api/admin/images/storage/test',
      null,
      expect.objectContaining({ skipErrorHandler: true })
    )
  })

  test('accepts the 502 status of a failed probe instead of throwing', async () => {
    const post = respond({ success: true })
    await testImageStorage()
    const config = post.mock.calls[0][2] as {
      validateStatus: (s: number) => boolean
    }
    expect(config.validateStatus(502)).toBe(true)
    expect(config.validateStatus(200)).toBe(true)
    expect(config.validateStatus(403)).toBe(false)
    expect(config.validateStatus(500)).toBe(false)
  })

  test.each([
    'not_configured',
    'access_denied',
    'unavailable',
    'verify_failed',
  ])('a failed probe returns the reason code %s', async (reason) => {
    respond({
      success: false,
      code: 'IMAGE_STORAGE_TEST_FAILED',
      reason,
      message: 'Image storage test failed',
    })
    await expect(testImageStorage()).resolves.toEqual({ ok: false, reason })
  })

  test('an unknown reason is shown as "unavailable", never as raw text', async () => {
    respond({
      success: false,
      code: 'IMAGE_STORAGE_TEST_FAILED',
      reason: 'AccessDenied: secret=abc',
    })
    await expect(testImageStorage()).resolves.toEqual({
      ok: false,
      reason: 'unavailable',
    })
  })

  test('any other failure is thrown for the caller to report', async () => {
    respond({ success: false, message: 'Too many requests' })
    await expect(testImageStorage()).rejects.toThrow()
  })
})
