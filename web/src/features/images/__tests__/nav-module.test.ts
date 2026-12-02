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
import { describe, expect, it } from 'vitest'

import {
  HEADER_NAV_DEFAULT,
  parseHeaderNavModules as parseSettingsNav,
  serializeHeaderNavModules,
} from '@/features/system-settings/maintenance/config'
import {
  getModuleAccessFromStatus,
  parseHeaderNavModules,
} from '@/lib/nav-modules'

describe('the images navigation module', () => {
  it('is off and public by default, so a site without image models has no dead entry', () => {
    expect(parseHeaderNavModules(undefined).images).toEqual({
      enabled: false,
      requireAuth: false,
    })
    expect(parseHeaderNavModules('').images).toEqual({
      enabled: false,
      requireAuth: false,
    })
    expect(
      parseHeaderNavModules('{"pricing":{"enabled":true}}').images
    ).toEqual({
      enabled: false,
      requireAuth: false,
    })
    expect(getModuleAccessFromStatus(null, 'images')).toEqual({
      enabled: false,
      requireAuth: false,
    })
    expect(HEADER_NAV_DEFAULT.images).toEqual({
      enabled: false,
      requireAuth: false,
    })
  })

  it('reads the administrator choice from the status payload', () => {
    const status = {
      HeaderNavModules: JSON.stringify({
        images: { enabled: true, requireAuth: true },
      }),
    }
    expect(getModuleAccessFromStatus(status, 'images')).toEqual({
      enabled: true,
      requireAuth: true,
    })
    expect(parseHeaderNavModules('{"images":true}').images).toEqual({
      enabled: true,
      requireAuth: false,
    })
  })

  it('does not disturb the other modules', () => {
    const parsed = parseHeaderNavModules('{"images":{"enabled":true}}')
    expect(parsed.pricing).toEqual({ enabled: true, requireAuth: false })
    expect(parsed.rankings).toEqual({ enabled: true, requireAuth: false })
  })

  it('keeps the module when the settings page saves the navigation again', () => {
    const parsed = parseSettingsNav(
      JSON.stringify({
        images: { enabled: true, requireAuth: false },
        docs: false,
      })
    )
    expect(parsed.images).toEqual({ enabled: true, requireAuth: false })
    const saved = JSON.parse(serializeHeaderNavModules(parsed))
    expect(saved.images).toEqual({ enabled: true, requireAuth: false })
    expect(saved.docs).toBe(false)
  })
})
