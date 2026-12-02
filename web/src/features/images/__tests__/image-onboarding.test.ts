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
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

import type { AuthUser } from '@/stores/auth-store'

import {
  clearReturnToImages,
  hasReturnToImages,
  markReturnToImages,
  RETURN_TO_MAX_AGE_MS,
  readImagesFlags,
  readUserImagesFlags,
  withImagesFlag,
  writeLocalImagesFlag,
} from '../lib/image-onboarding'
import { imagesAffordable } from '../lib/image-welcome'

const user = (setting?: AuthUser['setting']): AuthUser => ({
  id: 3,
  username: 'u',
  role: 1,
  setting,
})

beforeEach(() => {
  window.localStorage.clear()
  window.sessionStorage.clear()
})
afterEach(() => vi.restoreAllMocks())

describe('one-time image flags', () => {
  it('reads them from a JSON string or an object setting', () => {
    expect(
      readUserImagesFlags(user('{"images_welcome_dismissed":true}'))
    ).toEqual({ welcomeDismissed: true, nextStepShown: false })
    expect(
      readUserImagesFlags(user({ images_next_step_shown: true }))
    ).toEqual({ welcomeDismissed: false, nextStepShown: true })
  })

  it.each([undefined, '', 'not json', '[]', '"x"', 'null', '{"images_welcome_dismissed":"yes"}'])(
    'treats %j as nothing set',
    (setting) => {
      expect(readUserImagesFlags(user(setting))).toEqual({
        welcomeDismissed: false,
        nextStepShown: false,
      })
    }
  )

  it('counts a flag as set when either the server or the per-user cache has it', () => {
    writeLocalImagesFlag(3, 'nextStepShown')
    expect(readImagesFlags(user('{"images_welcome_dismissed":true}'))).toEqual({
      welcomeDismissed: true,
      nextStepShown: true,
    })
    expect(readImagesFlags({ ...user(), id: 4 })).toEqual({
      welcomeDismissed: false,
      nextStepShown: false,
    })
  })

  it('adds a flag to the setting without dropping other keys, keeping its shape', () => {
    expect(
      JSON.parse(String(withImagesFlag('{"onboarding_completed":true}', 'welcomeDismissed')))
    ).toEqual({ onboarding_completed: true, images_welcome_dismissed: true })
    expect(withImagesFlag({ a: 1 }, 'nextStepShown')).toEqual({
      a: 1,
      images_next_step_shown: true,
    })
    expect(withImagesFlag(undefined, 'nextStepShown')).toBe(
      '{"images_next_step_shown":true}'
    )
  })

  it('survives blocked storage', () => {
    vi.spyOn(window, 'localStorage', 'get').mockImplementation(() => {
      throw new Error('blocked')
    })
    expect(() => writeLocalImagesFlag(3, 'welcomeDismissed')).not.toThrow()
    expect(readImagesFlags(user())).toEqual({
      welcomeDismissed: false,
      nextStepShown: false,
    })
  })
})

describe('return_to marker', () => {
  it('is set, found and cleared as the enum value only', () => {
    expect(hasReturnToImages()).toBe(false)
    markReturnToImages(1_000)
    expect(window.sessionStorage.getItem('return_to')).toBe('images:1000')
    expect(hasReturnToImages(2_000)).toBe(true)
    clearReturnToImages()
    expect(hasReturnToImages()).toBe(false)
  })

  it('expires after two hours and removes the stale marker', () => {
    markReturnToImages(1_000)
    expect(hasReturnToImages(1_000 + RETURN_TO_MAX_AGE_MS)).toBe(true)
    expect(hasReturnToImages(1_001 + RETURN_TO_MAX_AGE_MS)).toBe(false)
    expect(window.sessionStorage.getItem('return_to')).toBeNull()
  })

  it('ignores a marker without a timestamp', () => {
    window.sessionStorage.setItem('return_to', 'images')
    expect(hasReturnToImages()).toBe(false)
  })

  it('ignores any other value and leaves it alone when clearing', () => {
    window.sessionStorage.setItem('return_to', 'https://evil.example')
    expect(hasReturnToImages()).toBe(false)
    clearReturnToImages()
    expect(window.sessionStorage.getItem('return_to')).toBe(
      'https://evil.example'
    )
  })

  it('does not throw when sessionStorage is blocked', () => {
    vi.spyOn(window, 'sessionStorage', 'get').mockImplementation(() => {
      throw new Error('blocked')
    })
    expect(() => markReturnToImages()).not.toThrow()
    expect(hasReturnToImages()).toBe(false)
    expect(() => clearReturnToImages()).not.toThrow()
  })
})

describe('imagesAffordable', () => {
  it('rounds down and absorbs float noise', () => {
    expect(imagesAffordable(3, 0.04)).toBe(75)
    expect(imagesAffordable(3, 0.1)).toBe(30)
    expect(imagesAffordable(0.05, 0.04)).toBe(1)
  })

  it('is zero for an empty balance and unknown without a usable price', () => {
    expect(imagesAffordable(0, 0.04)).toBe(0)
    expect(imagesAffordable(3, null)).toBeNull()
    expect(imagesAffordable(3, 0)).toBeNull()
    expect(imagesAffordable(3, Number.NaN)).toBeNull()
  })
})
