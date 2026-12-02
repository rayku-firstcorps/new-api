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
  buildStartOptions,
  parseRecommendedStart,
  resolveInitialChoice,
  startPath,
} from '../lib/start-choice'

describe('startPath', () => {
  it('sends images to the gallery and playground to the playground', () => {
    expect(startPath('images')).toBe('/images/gallery')
    expect(startPath('playground')).toBe('/playground')
  })

  it('has no one-step destination for coding and api', () => {
    expect(startPath('coding')).toBeNull()
    expect(startPath('api')).toBeNull()
  })

  it('ignores values outside the enum, such as a hostile path', () => {
    expect(startPath('//evil.example' as never)).toBeNull()
    expect(startPath('/images/gallery' as never)).toBeNull()
  })
})

describe('buildStartOptions', () => {
  it('lists images, playground, coding, api when nothing is recommended', () => {
    expect(buildStartOptions({ imagesEnabled: true })).toEqual([
      'images',
      'playground',
      'coding',
      'api',
    ])
  })

  it('drops images when the images module is off', () => {
    expect(buildStartOptions({ imagesEnabled: false })).toEqual([
      'playground',
      'coding',
      'api',
    ])
  })

  it('moves the recommended option first and keeps the rest in order', () => {
    expect(
      buildStartOptions({ imagesEnabled: true, recommended: 'coding' })
    ).toEqual(['coding', 'images', 'playground', 'api'])
  })

  it('ignores a recommendation for an option that is not offered', () => {
    expect(
      buildStartOptions({ imagesEnabled: false, recommended: 'images' })
    ).toEqual(['playground', 'coding', 'api'])
  })
})

describe('resolveInitialChoice', () => {
  const options = ['api', 'images', 'playground', 'coding'] as const

  it('preselects the recommended option when the user has no saved choice', () => {
    expect(resolveInitialChoice({ options, recommended: 'api' })).toBe('api')
  })

  it('lets the saved choice beat the recommendation', () => {
    expect(
      resolveInitialChoice({ options, saved: 'coding', recommended: 'api' })
    ).toBe('coding')
  })

  it('falls back to the first option without saved choice or recommendation', () => {
    expect(resolveInitialChoice({ options })).toBe('api')
  })

  it('ignores a saved choice that is no longer offered', () => {
    expect(
      resolveInitialChoice({
        options: ['playground', 'coding', 'api'],
        saved: 'images',
      })
    ).toBe('playground')
  })
})

describe('parseRecommendedStart', () => {
  it('reads a known recommended_start from the response data', () => {
    expect(
      parseRecommendedStart({
        success: true,
        data: { recommended_start: 'images' },
      })
    ).toBe('images')
  })

  it.each([
    undefined,
    null,
    'images',
    {},
    { data: null },
    { data: {} },
    { data: { recommended_start: 'none' } },
    { data: { recommended_start: 'admin' } },
    { data: { recommended_start: 7 } },
  ])('treats %j as no recommendation', (payload) => {
    expect(parseRecommendedStart(payload)).toBeUndefined()
  })
})
