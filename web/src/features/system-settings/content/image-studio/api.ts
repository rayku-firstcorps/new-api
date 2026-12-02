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
import * as z from 'zod'

import { api } from '@/lib/api'
import {
  createServerError,
  requireServerSuccess,
} from '@/lib/server-error-message'

import {
  STORAGE_TEST_ERROR_CODE,
  STORAGE_TEST_REASONS,
  type StorageTestReason,
} from './constants'

/** `GET /api/admin/images/storage`: what the options list cannot show. */
const storageStatusSchema = z.object({
  storage_driver: z.string(),
  s3_secret_configured: z.boolean(),
})
export type StorageStatus = z.infer<typeof storageStatusSchema>

export async function getImageStorageStatus(): Promise<StorageStatus> {
  const res = await api.get('/api/admin/images/storage')
  const body = requireServerSuccess(res.data) as { data?: unknown }
  return storageStatusSchema.parse(body.data)
}

/**
 * `GET /api/admin/images/unpriced-models`: the saved image models the relay would refuse for lack
 * of a price. `/api/pricing` cannot say: it shows a fallback ratio for models without a price.
 */
const unpricedModelsSchema = z.object({ models: z.array(z.string()) })

export async function getUnpricedImageModels(): Promise<string[]> {
  const res = await api.get('/api/admin/images/unpriced-models')
  const body = requireServerSuccess(res.data) as { data?: unknown }
  return unpricedModelsSchema.parse(body.data).models
}

export type StorageTestResult =
  | { ok: true }
  | { ok: false; reason: StorageTestReason }

function toReason(value: unknown): StorageTestReason {
  return (STORAGE_TEST_REASONS as readonly unknown[]).includes(value)
    ? (value as StorageTestReason)
    : 'unavailable'
}

/**
 * `POST /api/admin/images/storage/test`: writes, reads and deletes a probe object on the saved
 * driver. A failed probe is HTTP 502 with `code: IMAGE_STORAGE_TEST_FAILED` and a `reason` code;
 * that is a normal result here, anything else (permission, rate limit, ...) throws.
 */
export async function testImageStorage(): Promise<StorageTestResult> {
  const res = await api.post('/api/admin/images/storage/test', null, {
    skipErrorHandler: true,
    validateStatus: (status) =>
      (status >= 200 && status < 300) || status === 502,
  })
  const body = res.data as {
    success?: boolean
    code?: string
    reason?: unknown
  }
  if (body?.success === true) return { ok: true }
  if (body?.code === STORAGE_TEST_ERROR_CODE) {
    return { ok: false, reason: toReason(body.reason) }
  }
  throw createServerError(body)
}
