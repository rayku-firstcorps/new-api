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

import {
  parsePreviewPromotion,
  previewRewardKind,
  type PreviewPromotion,
} from '../signup-preview'

const imagesLink = {
  code: 'ad1',
  landing_title: '  Make images  ',
  activity_type: 'quota_reward',
  display_reward_quota: 500000,
  recommended_start: 'images',
}

describe('parsePreviewPromotion', () => {
  test('a full public response keeps the fields the preview needs', () => {
    expect(parsePreviewPromotion(imagesLink)).toEqual({
      title: 'Make images',
      activityType: 'quota_reward',
      rewardQuota: 500000,
      recommendedStart: 'images',
    })
  })

  test.each([null, undefined, 'x', 7, true])(
    'a non-object payload (%s) gives nothing',
    (raw) => {
      expect(parsePreviewPromotion(raw)).toBeNull()
    }
  )

  test('an older response without the new fields is not a gallery link', () => {
    expect(parsePreviewPromotion({ code: 'old', reward_quota: 5 })).toEqual({
      title: '',
      activityType: 'none',
      rewardQuota: 0,
      recommendedStart: 'none',
    })
  })

  test('unknown enum values and bad numbers fall back safely', () => {
    expect(
      parsePreviewPromotion({
        ...imagesLink,
        recommended_start: '/evil',
        activity_type: 'other',
        display_reward_quota: Number.NaN,
      })
    ).toMatchObject({
      recommendedStart: 'none',
      activityType: 'none',
      rewardQuota: 0,
    })
    expect(
      parsePreviewPromotion({ ...imagesLink, display_reward_quota: '9' })
    ).toMatchObject({ rewardQuota: 0 })
  })

  test('a very long title is cut', () => {
    const parsed = parsePreviewPromotion({
      ...imagesLink,
      landing_title: 'x'.repeat(500),
    })
    expect(parsed?.title).toHaveLength(80)
  })
})

describe('previewRewardKind', () => {
  const base: PreviewPromotion = {
    title: '',
    activityType: 'quota_reward',
    rewardQuota: 100,
    recommendedStart: 'images',
  }

  test('a rewarding activity names its kind', () => {
    expect(previewRewardKind(base)).toBe('quota_reward')
    expect(previewRewardKind({ ...base, activityType: 'trial_coupon' })).toBe(
      'trial_coupon'
    )
  })

  test('no amount or no activity falls back to the site bonus hint', () => {
    expect(previewRewardKind({ ...base, rewardQuota: 0 })).toBe('none')
    expect(previewRewardKind({ ...base, activityType: 'none' })).toBe('none')
  })
})
