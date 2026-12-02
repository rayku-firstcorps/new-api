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

import { monthRangeUtc, summarizeImages } from '../lib/image-period'

describe('summarizeImages', () => {
  it('counts made images, sums known quotas and keeps unknown ones apart', () => {
    expect(
      summarizeImages([
        { kind: 'generate', quota: 100 },
        { kind: 'edit', quota: 50 },
        { kind: 'generate', quota: null },
        { kind: 'upload', quota: null },
      ])
    ).toEqual({ count: 3, quota: 150, unpriced: 1 })
  })

  it('has no total, not zero, when no image has a known cost', () => {
    expect(summarizeImages([{ kind: 'generate', quota: null }])).toEqual({
      count: 1,
      quota: null,
      unpriced: 1,
    })
  })
})

describe('monthRangeUtc', () => {
  it('spans the UTC month of the given time to its last second', () => {
    const range = monthRangeUtc(Date.UTC(2026, 11, 2, 12))
    expect(range.from).toBe(Date.UTC(2026, 11, 1) / 1000)
    expect(range.to).toBe(Date.UTC(2027, 0, 1) / 1000 - 1)
  })
})
