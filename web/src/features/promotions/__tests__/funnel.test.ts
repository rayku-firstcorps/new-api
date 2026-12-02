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
  buildStartChoiceRows,
  formatFunnelCount,
  formatFunnelRate,
} from '../lib/funnel'
import { normalizeRecommendedStart } from '../lib/recommended-start'

describe('formatFunnelRate', () => {
  test.each([
    [0, 0],
    [5, 0],
    [3, -1],
    [undefined, 10],
  ])('shows a dash instead of dividing %j by %j', (numerator, denominator) => {
    expect(formatFunnelRate(numerator, denominator)).toBe('—')
  })

  test.each([
    [0, 10, '0%'],
    [1, 8, '12.5%'],
    [1, 3, '33.3%'],
    [10, 10, '100%'],
    [1, 20, '5%'],
  ])('%j of %j is %s', (numerator, denominator, expected) => {
    expect(formatFunnelRate(numerator, denominator)).toBe(expected)
  })
})

describe('formatFunnelCount', () => {
  test('appends the rate of registrations', () => {
    expect(formatFunnelCount(2, 8)).toBe('2 (25%)')
  })

  test('shows only the count when nobody registered yet', () => {
    expect(formatFunnelCount(0, 0)).toBe('0')
  })

  test('shows a dash while the number is unknown', () => {
    expect(formatFunnelCount(undefined, 8)).toBe('—')
  })
})

describe('buildStartChoiceRows', () => {
  test('lists every choice in a fixed order with its share of registrations', () => {
    const rows = buildStartChoiceRows({
      registrations: 10,
      start_choices: {
        images: 5,
        playground: 2,
        coding: 1,
        api: 0,
        skipped: 1,
        none: 1,
      },
    })
    expect(rows.map((row) => row.key)).toEqual([
      'images',
      'playground',
      'coding',
      'api',
      'skipped',
      'none',
    ])
    expect(rows[0]).toMatchObject({ label: 'Gallery', count: 5, share: '50%' })
    expect(rows[3]).toMatchObject({ count: 0, share: '0%' })
  })

  test('shows dashes for the shares when there are no registrations', () => {
    const rows = buildStartChoiceRows({
      registrations: 0,
      start_choices: {
        images: 0,
        playground: 0,
        coding: 0,
        api: 0,
        skipped: 0,
        none: 0,
      },
    })
    expect(new Set(rows.map((row) => row.share))).toEqual(new Set(['—']))
  })
})

describe('normalizeRecommendedStart', () => {
  test.each(['none', 'images', 'playground', 'coding', 'api'])(
    'keeps %s',
    (value) => {
      expect(normalizeRecommendedStart(value)).toBe(value)
    }
  )

  test.each([['dashboard'], [''], [undefined], [null], [3], ['Images']])(
    'reads %j as none',
    (value) => {
      expect(normalizeRecommendedStart(value)).toBe('none')
    }
  )
})
