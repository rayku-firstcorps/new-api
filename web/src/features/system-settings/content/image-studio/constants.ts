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
/**
 * Limits and allow-lists of the `image_studio_setting` options. They mirror
 * `setting/operation_setting/image_studio_setting.go`; the server stays the authority.
 */

export const IMAGE_STUDIO_OPTION_PREFIX = 'image_studio_setting.'
export const IMAGE_STUDIO_S3_SECRET_KEY = 'image_studio_setting.s3_secret'

export const IMAGE_STUDIO_QUALITIES = [
  'auto',
  'low',
  'medium',
  'high',
  'standard',
  'hd',
] as const

/** Sizes offered as suggestions; any `WxH` (2-4 digits each) or `auto` can be typed. */
export const IMAGE_STUDIO_SIZE_PRESETS = [
  'auto',
  '1024x1024',
  '1536x1024',
  '1024x1536',
  '2048x2048',
] as const

export const STORAGE_DRIVERS = ['local', 's3'] as const
export type StorageDriver = (typeof STORAGE_DRIVERS)[number]

export const IMAGE_STUDIO_LIMITS = {
  maxModels: 50,
  maxModelSizes: 30,
  maxShowcaseHosts: 50,
  modelNameLength: 128,
  maxN: { min: 1, max: 4 },
  promptChars: { min: 1, max: 100000 },
  /** Mebibytes; the option itself is in bytes (1 KiB to 64 MiB). */
  uploadMb: { min: 1 / 1024, max: 64 },
  imagesPerUser: { min: 1, max: 1000000 },
  runningJobs: { min: 1, max: 20 },
  jobsPerMinute: { min: 1, max: 600 },
  jobTimeoutSeconds: { min: 30, max: 1800 },
  localDirLength: 512,
  s3FieldLength: 512,
  s3PrefixLength: 200,
} as const

export const BYTES_PER_MB = 1024 * 1024

/** Reasons returned by `POST /api/admin/images/storage/test` (codes only, never details). */
export const STORAGE_TEST_REASONS = [
  'not_configured',
  'access_denied',
  'unavailable',
  'verify_failed',
] as const
export type StorageTestReason = (typeof STORAGE_TEST_REASONS)[number]

export const STORAGE_TEST_ERROR_CODE = 'IMAGE_STORAGE_TEST_FAILED'
