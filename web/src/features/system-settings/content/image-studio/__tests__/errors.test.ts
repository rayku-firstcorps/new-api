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
import { describe, expect, test } from 'vitest'

import { settingErrorOf, SETTING_ERROR_KEY } from '../lib/errors'

function rejection(field: string) {
  return new Error('failed', {
    cause: {
      success: false,
      message: `Invalid image studio setting: ${field}`,
      message_key: SETTING_ERROR_KEY,
      message_params: { field },
    },
  })
}

describe('settingErrorOf', () => {
  test.each([
    ['max_upload_bytes', 'max_upload_mb'],
    ['model', 'models'],
    ['sizes', 'models'],
    ['showcase_hosts', 'showcase_hosts'],
    ['s3_endpoint', 's3_endpoint'],
    ['s3_secret', 's3_secret'],
  ])(
    'maps the server field %s to the form field %s',
    (serverField, formField) => {
      const mapped = settingErrorOf(rejection(serverField))
      expect(mapped?.field).toBe(formField)
      expect(mapped?.message).toContain(serverField)
    }
  )

  test('an unknown field, another message or a plain error is not a setting error', () => {
    expect(settingErrorOf(rejection('nonsense'))).toBeNull()
    expect(
      settingErrorOf(
        new Error('x', {
          cause: {
            message_key: 'Something else',
            message_params: { field: 'models' },
          },
        })
      )
    ).toBeNull()
    expect(settingErrorOf(new Error('network down'))).toBeNull()
    expect(settingErrorOf(undefined)).toBeNull()
  })
})
