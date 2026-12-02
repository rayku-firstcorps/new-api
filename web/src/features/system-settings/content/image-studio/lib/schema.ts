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
import type { TFunction } from 'i18next'
import * as z from 'zod'

import type { ContentSettings } from '../../../types'
import {
  BYTES_PER_MB,
  IMAGE_STUDIO_LIMITS,
  IMAGE_STUDIO_QUALITIES,
  IMAGE_STUDIO_S3_SECRET_KEY,
  IMAGE_STUDIO_OPTION_PREFIX,
  STORAGE_DRIVERS,
  type StorageDriver,
} from '../constants'
import {
  isBareHostname,
  isValidLocalDir,
  isValidModelName,
  isValidQuality,
  isValidS3Bucket,
  isValidS3Credential,
  isValidS3Endpoint,
  isValidS3Prefix,
  isValidS3Region,
  isValidSize,
} from './validators'

export type ImageModelRow = {
  model: string
  sizes: string[]
  qualities: string[]
  max_n: number
  supports_edit: boolean
}

export type ImageStudioFormValues = {
  models: ImageModelRow[]
  max_prompt_chars: number
  max_upload_mb: number
  max_images_per_user: number
  max_running_jobs_per_user: number
  jobs_per_minute_per_user: number
  job_timeout_seconds: number
  showcase_hosts: string[]
  /** The one group every image request runs in; empty = not set (generation is off). */
  group: string
  storage_driver: StorageDriver
  local_dir: string
  s3_endpoint: string
  s3_region: string
  s3_bucket: string
  s3_prefix: string
  s3_access_key_id: string
  /** Write-only: never filled from the server; empty on save means "keep the current secret". */
  s3_secret: string
  s3_force_path_style: boolean
}

export type OptionUpdate = { key: string; value: string | number | boolean }

export const NEW_MODEL_ROW: ImageModelRow = {
  model: '',
  sizes: ['1024x1024'],
  qualities: ['auto'],
  max_n: 1,
  supports_edit: false,
}

function asStringList(value: unknown): string[] {
  if (!Array.isArray(value)) return []
  return value.filter((item): item is string => typeof item === 'string')
}

/** Reads the stored `models` option; anything unreadable yields an empty list. */
export function parseModels(json: string): ImageModelRow[] {
  let parsed: unknown
  try {
    parsed = JSON.parse(json)
  } catch {
    return []
  }
  if (!Array.isArray(parsed)) return []
  return parsed.flatMap((entry): ImageModelRow[] => {
    if (!entry || typeof entry !== 'object') return []
    const row = entry as Record<string, unknown>
    if (typeof row.model !== 'string') return []
    return [
      {
        model: row.model,
        sizes: asStringList(row.sizes),
        qualities: asStringList(row.qualities),
        max_n: typeof row.max_n === 'number' ? row.max_n : 1,
        supports_edit: row.supports_edit === true,
      },
    ]
  })
}

export function parseHosts(json: string): string[] {
  try {
    return asStringList(JSON.parse(json))
  } catch {
    return []
  }
}

export function settingsToFormValues(
  settings: ContentSettings
): ImageStudioFormValues {
  const driver = settings['image_studio_setting.storage_driver']
  return {
    models: parseModels(settings['image_studio_setting.models']),
    max_prompt_chars: settings['image_studio_setting.max_prompt_chars'],
    max_upload_mb:
      settings['image_studio_setting.max_upload_bytes'] / BYTES_PER_MB,
    max_images_per_user: settings['image_studio_setting.max_images_per_user'],
    max_running_jobs_per_user:
      settings['image_studio_setting.max_running_jobs_per_user'],
    jobs_per_minute_per_user:
      settings['image_studio_setting.jobs_per_minute_per_user'],
    job_timeout_seconds: settings['image_studio_setting.job_timeout_seconds'],
    showcase_hosts: parseHosts(settings['image_studio_setting.showcase_hosts']),
    group: settings['image_studio_setting.group'] ?? '',
    storage_driver: driver === 's3' ? 's3' : 'local',
    local_dir: settings['image_studio_setting.local_dir'],
    s3_endpoint: settings['image_studio_setting.s3_endpoint'],
    s3_region: settings['image_studio_setting.s3_region'],
    s3_bucket: settings['image_studio_setting.s3_bucket'],
    s3_prefix: settings['image_studio_setting.s3_prefix'],
    s3_access_key_id: settings['image_studio_setting.s3_access_key_id'],
    s3_secret: '',
    s3_force_path_style: settings['image_studio_setting.s3_force_path_style'],
  }
}

export const maxUploadBytes = (megabytes: number): number =>
  Math.round(megabytes * BYTES_PER_MB)

/** The models option exactly as it is stored: trimmed names, no extra fields. */
export function serializeModels(models: ImageModelRow[]): string {
  return JSON.stringify(
    models.map((entry) => ({
      model: entry.model,
      sizes: entry.sizes,
      qualities: entry.qualities,
      max_n: entry.max_n,
      supports_edit: entry.supports_edit,
    }))
  )
}

const PLAIN_FIELDS = [
  'max_prompt_chars',
  'max_images_per_user',
  'max_running_jobs_per_user',
  'jobs_per_minute_per_user',
  'job_timeout_seconds',
  'group',
  'storage_driver',
  'local_dir',
  's3_endpoint',
  's3_region',
  's3_bucket',
  's3_prefix',
  's3_access_key_id',
  's3_force_path_style',
] as const

/**
 * The option writes needed to turn `saved` into `values`: only changed fields, typed the way the
 * options API expects. A non-empty secret is always sent (it cannot be compared); an empty one is
 * never sent, so the stored secret is kept.
 */
export function buildOptionUpdates(
  values: ImageStudioFormValues,
  saved: ImageStudioFormValues
): OptionUpdate[] {
  const updates: OptionUpdate[] = []
  const prefix = IMAGE_STUDIO_OPTION_PREFIX

  if (serializeModels(values.models) !== serializeModels(saved.models)) {
    updates.push({
      key: `${prefix}models`,
      value: serializeModels(values.models),
    })
  }
  for (const field of PLAIN_FIELDS) {
    if (values[field] !== saved[field]) {
      updates.push({ key: `${prefix}${field}`, value: values[field] })
    }
  }
  const bytes = maxUploadBytes(values.max_upload_mb)
  if (bytes !== maxUploadBytes(saved.max_upload_mb)) {
    updates.push({ key: `${prefix}max_upload_bytes`, value: bytes })
  }
  if (
    JSON.stringify(values.showcase_hosts) !==
    JSON.stringify(saved.showcase_hosts)
  ) {
    updates.push({
      key: `${prefix}showcase_hosts`,
      value: JSON.stringify(values.showcase_hosts),
    })
  }
  if (values.s3_secret !== '') {
    updates.push({ key: IMAGE_STUDIO_S3_SECRET_KEY, value: values.s3_secret })
  }
  return orderStorageDriverUpdate(updates, values.storage_driver)
}

/**
 * Options are saved one by one and go live at once, so the order must never leave a half-applied
 * storage setup. Switching to S3 writes the driver last (after the bucket and credentials it needs);
 * switching away writes it first (so the S3 fields can then be cleared).
 */
function orderStorageDriverUpdate(
  updates: OptionUpdate[],
  driver: ImageStudioFormValues['storage_driver']
): OptionUpdate[] {
  const driverKey = `${IMAGE_STUDIO_OPTION_PREFIX}storage_driver`
  const driverUpdate = updates.find((update) => update.key === driverKey)
  if (!driverUpdate) return updates
  const others = updates.filter((update) => update !== driverUpdate)
  return driver === 's3' ? [...others, driverUpdate] : [driverUpdate, ...others]
}

type IssueContext = z.RefinementCtx

function addIssue(
  ctx: IssueContext,
  message: string,
  path: (string | number)[]
) {
  ctx.addIssue({ code: 'custom', message, path })
}

function checkModels(
  models: ImageModelRow[],
  ctx: IssueContext,
  t: TFunction
): void {
  const seen = new Set<string>()
  models.forEach((entry, index) => {
    if (!isValidModelName(entry.model)) {
      addIssue(
        ctx,
        t(
          'Enter a model name of up to {{count}} characters, without leading or trailing spaces',
          {
            count: IMAGE_STUDIO_LIMITS.modelNameLength,
          }
        ),
        [index, 'model']
      )
    } else if (seen.has(entry.model)) {
      addIssue(ctx, t('This model is already in the list'), [index, 'model'])
    }
    seen.add(entry.model)
  })
}

/** The form schema, with the same rules as the server's `ValidateImageStudioOption`. */
export function createImageStudioSchema(t: TFunction) {
  const whole = (min: number, max: number) => {
    const message = t('Enter a whole number from {{min}} to {{max}}', {
      min,
      max,
    })
    return z.number(message).int(message).min(min, message).max(max, message)
  }
  const limits = IMAGE_STUDIO_LIMITS

  const modelRow = z.object({
    model: z.string(),
    sizes: z.array(z.string()).superRefine((sizes, ctx) => {
      const count = sizes.length
      if (count < 1 || count > limits.maxModelSizes) {
        addIssue(
          ctx,
          t('Choose between 1 and {{max}} sizes', {
            max: limits.maxModelSizes,
          }),
          []
        )
      } else if (!sizes.every(isValidSize)) {
        addIssue(
          ctx,
          t('Sizes are "auto" or width x height such as 1024x1024'),
          []
        )
      }
    }),
    qualities: z.array(z.string()).superRefine((qualities, ctx) => {
      if (qualities.length < 1) {
        addIssue(ctx, t('Choose at least one quality'), [])
      } else if (!qualities.every(isValidQuality)) {
        addIssue(
          ctx,
          t('Qualities can be {{list}}', {
            list: IMAGE_STUDIO_QUALITIES.join(', '),
          }),
          []
        )
      }
    }),
    max_n: whole(limits.maxN.min, limits.maxN.max),
    supports_edit: z.boolean(),
  })

  const uploadMessage = t('Enter a size from {{min}} MB to {{max}} MB', {
    min: '0.001',
    max: limits.uploadMb.max,
  })
  return z.object({
    models: z
      .array(modelRow)
      .max(
        limits.maxModels,
        t('You can offer at most {{count}} models', { count: limits.maxModels })
      )
      .superRefine((models, ctx) => checkModels(models, ctx, t)),
    max_prompt_chars: whole(limits.promptChars.min, limits.promptChars.max),
    max_upload_mb: z
      .number(uploadMessage)
      .min(limits.uploadMb.min, uploadMessage)
      .max(limits.uploadMb.max, uploadMessage),
    max_images_per_user: whole(
      limits.imagesPerUser.min,
      limits.imagesPerUser.max
    ),
    max_running_jobs_per_user: whole(
      limits.runningJobs.min,
      limits.runningJobs.max
    ),
    jobs_per_minute_per_user: whole(
      limits.jobsPerMinute.min,
      limits.jobsPerMinute.max
    ),
    job_timeout_seconds: whole(
      limits.jobTimeoutSeconds.min,
      limits.jobTimeoutSeconds.max
    ),
    showcase_hosts: z.array(z.string()).superRefine((hosts, ctx) => {
      if (hosts.length > limits.maxShowcaseHosts) {
        addIssue(
          ctx,
          t('You can allow at most {{count}} hosts', {
            count: limits.maxShowcaseHosts,
          }),
          []
        )
      } else if (!hosts.every(isBareHostname)) {
        addIssue(
          ctx,
          t(
            'Use lower-case host names such as images.example.com, without https://, a port or a path'
          ),
          []
        )
      }
    }),
    group: z
      .string()
      .refine(
        (value) => value !== 'auto' && value.length <= 64,
        t('Choose one of the existing groups')
      ),
    storage_driver: z.enum(STORAGE_DRIVERS),
    local_dir: z.string().refine(
      isValidLocalDir,
      t('Enter a directory of up to {{count}} characters', {
        count: limits.localDirLength,
      })
    ),
    s3_endpoint: z
      .string()
      .refine(
        isValidS3Endpoint,
        t(
          'Enter an http(s) address without a path, such as https://s3.example.com'
        )
      ),
    s3_region: z
      .string()
      .refine(
        isValidS3Region,
        t('Use letters, digits and hyphens, up to 64 characters')
      ),
    s3_bucket: z
      .string()
      .refine(
        isValidS3Bucket,
        t(
          'Use a valid bucket name: lower-case letters, digits, dots and hyphens, 3 to 63 characters'
        )
      ),
    s3_prefix: z.string().refine(
      isValidS3Prefix,
      t(
        'Use letters, digits, dots, hyphens, underscores and slashes, up to {{count}} characters, without ".."',
        {
          count: limits.s3PrefixLength,
        }
      )
    ),
    s3_access_key_id: z.string().refine(
      isValidS3Credential,
      t('Use a single line of up to {{count}} characters', {
        count: limits.s3FieldLength,
      })
    ),
    s3_secret: z.string().refine(
      isValidS3Credential,
      t('Use a single line of up to {{count}} characters', {
        count: limits.s3FieldLength,
      })
    ),
    s3_force_path_style: z.boolean(),
  })
}
