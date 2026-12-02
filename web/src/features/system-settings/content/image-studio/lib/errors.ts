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
import {
  getServerErrorSources,
  getServerMessage,
} from '@/lib/server-error-message'

import type { ImageStudioFormValues } from './schema'

/** The message key the server uses when an `image_studio_setting.*` value is rejected. */
export const SETTING_ERROR_KEY = 'Invalid image studio setting: {{field}}'

type FormField = keyof ImageStudioFormValues

/** Server field names (the part after `image_studio_setting.`) and the form field that shows them. */
const SERVER_FIELD_TO_FORM: Record<string, FormField> = {
  models: 'models',
  model: 'models',
  sizes: 'models',
  qualities: 'models',
  max_n: 'models',
  showcase_hosts: 'showcase_hosts',
  group: 'group',
  max_prompt_chars: 'max_prompt_chars',
  max_upload_bytes: 'max_upload_mb',
  max_images_per_user: 'max_images_per_user',
  max_running_jobs_per_user: 'max_running_jobs_per_user',
  jobs_per_minute_per_user: 'jobs_per_minute_per_user',
  job_timeout_seconds: 'job_timeout_seconds',
  storage_driver: 'storage_driver',
  local_dir: 'local_dir',
  s3_endpoint: 's3_endpoint',
  s3_region: 's3_region',
  s3_bucket: 's3_bucket',
  s3_prefix: 's3_prefix',
  s3_access_key_id: 's3_access_key_id',
  s3_secret: 's3_secret',
  s3_force_path_style: 's3_force_path_style',
}

/**
 * Which form field a rejected save belongs to, with the translated server message, or `null` when
 * the failure is not a setting validation error (network, permission, ...).
 */
export function settingErrorOf(
  error: unknown
): { field: FormField; message: string } | null {
  for (const source of getServerErrorSources(error)) {
    if (source.message_key !== SETTING_ERROR_KEY) continue
    const params = source.message_params
    if (!params || typeof params !== 'object') continue
    const serverField = (params as Record<string, unknown>).field
    if (typeof serverField !== 'string') continue
    const field = SERVER_FIELD_TO_FORM[serverField]
    if (field) return { field, message: getServerMessage(source) ?? '' }
  }
  return null
}
