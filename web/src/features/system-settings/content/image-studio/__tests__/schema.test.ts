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
import { describe, expect, test } from 'vitest'

import type { ContentSettings } from '../../../types'
import { BYTES_PER_MB } from '../constants'
import {
  buildOptionUpdates,
  createImageStudioSchema,
  maxUploadBytes,
  parseHosts,
  parseModels,
  serializeModels,
  settingsToFormValues,
  type ImageStudioFormValues,
} from '../lib/schema'

const t = ((key: string) => key) as unknown as TFunction

const SETTINGS = {
  'image_studio_setting.models': JSON.stringify([
    {
      model: 'gpt-image-1',
      sizes: ['1024x1024'],
      qualities: ['auto'],
      max_n: 2,
      supports_edit: true,
    },
  ]),
  'image_studio_setting.max_prompt_chars': 32000,
  'image_studio_setting.max_upload_bytes': 10 * BYTES_PER_MB,
  'image_studio_setting.max_images_per_user': 5000,
  'image_studio_setting.max_running_jobs_per_user': 2,
  'image_studio_setting.jobs_per_minute_per_user': 6,
  'image_studio_setting.job_timeout_seconds': 300,
  'image_studio_setting.showcase_hosts': '["images.example.com"]',
  'image_studio_setting.storage_driver': 'local',
  'image_studio_setting.local_dir': 'image-studio',
  'image_studio_setting.s3_endpoint': '',
  'image_studio_setting.s3_region': '',
  'image_studio_setting.s3_bucket': '',
  'image_studio_setting.s3_prefix': '',
  'image_studio_setting.s3_access_key_id': '',
  'image_studio_setting.s3_force_path_style': false,
} as unknown as ContentSettings

function saved(): ImageStudioFormValues {
  return settingsToFormValues(SETTINGS)
}

describe('parseModels / parseHosts', () => {
  test('read the stored JSON options', () => {
    expect(parseModels(SETTINGS['image_studio_setting.models'])).toEqual([
      {
        model: 'gpt-image-1',
        sizes: ['1024x1024'],
        qualities: ['auto'],
        max_n: 2,
        supports_edit: true,
      },
    ])
    expect(parseHosts('["a.example.com"]')).toEqual(['a.example.com'])
  })

  test.each(['', 'not json', '{}', 'null', '[1,2]', '[{"sizes":[]}]'])(
    'unreadable models %j become an empty list',
    (json) => expect(parseModels(json)).toEqual([])
  )

  test('hosts that are not strings are dropped', () => {
    expect(parseHosts('["a.example.com", 3, null]')).toEqual(['a.example.com'])
    expect(parseHosts('oops')).toEqual([])
  })
})

describe('settingsToFormValues', () => {
  test('shows the upload limit in megabytes and never carries a secret', () => {
    const values = saved()
    expect(values.max_upload_mb).toBe(10)
    expect(values.s3_secret).toBe('')
    expect(values.showcase_hosts).toEqual(['images.example.com'])
    expect(values.storage_driver).toBe('local')
  })

  test('an unknown driver falls back to local', () => {
    const values = settingsToFormValues({
      ...SETTINGS,
      'image_studio_setting.storage_driver': 'ftp',
    })
    expect(values.storage_driver).toBe('local')
  })
})

describe('buildOptionUpdates', () => {
  test('sends nothing when nothing changed', () => {
    expect(buildOptionUpdates(saved(), saved())).toEqual([])
  })

  test('sends only the fields that changed, typed for the options API', () => {
    const values = {
      ...saved(),
      max_prompt_chars: 1000,
      s3_force_path_style: true,
    }
    expect(buildOptionUpdates(values, saved())).toEqual([
      { key: 'image_studio_setting.max_prompt_chars', value: 1000 },
      { key: 'image_studio_setting.s3_force_path_style', value: true },
    ])
  })

  test('converts megabytes back to whole bytes', () => {
    const values = { ...saved(), max_upload_mb: 2.5 }
    expect(buildOptionUpdates(values, saved())).toEqual([
      {
        key: 'image_studio_setting.max_upload_bytes',
        value: 2.5 * BYTES_PER_MB,
      },
    ])
    expect(maxUploadBytes(0.001)).toBe(1049)
  })

  test('switching to S3 saves the driver after the bucket and secret it needs', () => {
    const values = {
      ...saved(),
      storage_driver: 's3' as const,
      s3_bucket: 'my-bucket',
      s3_secret: 'secret',
    }
    const keys = buildOptionUpdates(values, saved()).map((u) => u.key)
    expect(keys.at(-1)).toBe('image_studio_setting.storage_driver')
    expect(keys).toContain('image_studio_setting.s3_bucket')
    expect(keys).toContain('image_studio_setting.s3_secret')
  })

  test('switching away from S3 saves the driver before the S3 fields are cleared', () => {
    const s3Saved = {
      ...saved(),
      storage_driver: 's3' as const,
      s3_bucket: 'my-bucket',
    }
    const values = { ...s3Saved, storage_driver: 'local' as const, s3_bucket: '' }
    const keys = buildOptionUpdates(values, s3Saved).map((u) => u.key)
    expect(keys[0]).toBe('image_studio_setting.storage_driver')
  })

  test('serializes models and hosts as JSON strings', () => {
    const values = saved()
    values.models = [
      ...values.models,
      {
        model: 'x-1',
        sizes: ['auto'],
        qualities: ['hd'],
        max_n: 1,
        supports_edit: false,
      },
    ]
    values.showcase_hosts = ['cdn.example.com']
    const updates = buildOptionUpdates(values, saved())
    expect(updates).toEqual([
      {
        key: 'image_studio_setting.models',
        value: serializeModels(values.models),
      },
      {
        key: 'image_studio_setting.showcase_hosts',
        value: '["cdn.example.com"]',
      },
    ])
    expect(JSON.parse(String(updates[0].value))).toHaveLength(2)
  })

  test('an empty secret is never sent, so the stored secret is kept', () => {
    const values = { ...saved(), s3_secret: '' }
    expect(buildOptionUpdates(values, saved())).toEqual([])
  })

  test('a typed secret is sent under the write-only key', () => {
    const values = { ...saved(), s3_secret: 'new-secret' }
    expect(buildOptionUpdates(values, saved())).toEqual([
      { key: 'image_studio_setting.s3_secret', value: 'new-secret' },
    ])
  })
})

describe('createImageStudioSchema', () => {
  const schema = createImageStudioSchema(t)
  const issues = (values: ImageStudioFormValues) => {
    const result = schema.safeParse(values)
    return result.success
      ? []
      : result.error.issues.map((issue) => ({
          path: issue.path.join('.'),
          message: issue.message,
        }))
  }

  test('the saved settings are valid', () => {
    expect(issues(saved())).toEqual([])
  })

  test('a duplicate model name is reported on the second row', () => {
    const values = saved()
    values.models = [values.models[0], { ...values.models[0] }]
    expect(issues(values)).toEqual([
      { path: 'models.1.model', message: 'This model is already in the list' },
    ])
  })

  test('a model name with surrounding spaces or no name is rejected', () => {
    const values = saved()
    values.models = [
      { ...values.models[0], model: ' x' },
      { ...values.models[0], model: '' },
    ]
    expect(issues(values).map((issue) => issue.path)).toEqual([
      'models.0.model',
      'models.1.model',
    ])
  })

  test('an invalid size is one error on the sizes field', () => {
    const values = saved()
    values.models = [{ ...values.models[0], sizes: ['1024x1024', 'huge'] }]
    expect(issues(values).map((issue) => issue.path)).toEqual([
      'models.0.sizes',
    ])
  })

  test('a model needs at least one size and one quality', () => {
    const values = saved()
    values.models = [{ ...values.models[0], sizes: [], qualities: [] }]
    expect(issues(values).map((issue) => issue.path)).toEqual([
      'models.0.sizes',
      'models.0.qualities',
    ])
  })

  test.each([0, 5, 1.5])('images per request %s is rejected', (maxN) => {
    const values = saved()
    values.models = [{ ...values.models[0], max_n: maxN }]
    expect(issues(values).map((issue) => issue.path)).toEqual([
      'models.0.max_n',
    ])
  })

  test('numeric limits follow the server ranges', () => {
    const values = {
      ...saved(),
      max_prompt_chars: 0,
      max_upload_mb: 65,
      max_images_per_user: 1000001,
      max_running_jobs_per_user: 21,
      jobs_per_minute_per_user: 601,
      job_timeout_seconds: 29,
    }
    expect(
      issues(values)
        .map((issue) => issue.path)
        .sort()
    ).toEqual([
      'job_timeout_seconds',
      'jobs_per_minute_per_user',
      'max_images_per_user',
      'max_prompt_chars',
      'max_running_jobs_per_user',
      'max_upload_mb',
    ])
  })

  test('showcase hosts must be bare lower-case host names', () => {
    const values = {
      ...saved(),
      showcase_hosts: ['https://images.example.com'],
    }
    expect(issues(values).map((issue) => issue.path)).toEqual([
      'showcase_hosts',
    ])
  })

  test('storage fields are validated even for the hidden driver', () => {
    const values = {
      ...saved(),
      local_dir: ' ',
      s3_endpoint: 'https://s3.example.com/bucket',
      s3_bucket: 'BAD',
      s3_prefix: '../x',
      s3_region: 'us_east',
      s3_access_key_id: 'a\nb',
      s3_secret: 'a\nb',
    }
    expect(
      issues(values)
        .map((issue) => issue.path)
        .sort()
    ).toEqual([
      'local_dir',
      's3_access_key_id',
      's3_bucket',
      's3_endpoint',
      's3_prefix',
      's3_region',
      's3_secret',
    ])
  })

  test('more than 50 models are rejected', () => {
    const values = saved()
    values.models = Array.from({ length: 51 }, (_, index) => ({
      ...values.models[0],
      model: `m-${index}`,
    }))
    expect(issues(values).map((issue) => issue.path)).toEqual(['models'])
  })
})
