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
  aspectRatioStyle,
  formatImageSize,
  ratioLabel,
  ratioOf,
} from '../lib/images'

describe('ratioOf', () => {
  it('classifies the orientation, treating 2% as square', () => {
    expect(ratioOf(1024, 1024)).toBe('square')
    expect(ratioOf(1254, 1254)).toBe('square')
    expect(ratioOf(1040, 1024)).toBe('square')
    expect(ratioOf(1536, 1024)).toBe('landscape')
    expect(ratioOf(1672, 941)).toBe('landscape')
    expect(ratioOf(1024, 1536)).toBe('portrait')
  })

  it('treats a missing size as square', () => {
    expect(ratioOf(0, 100)).toBe('square')
    expect(ratioOf(Number.NaN, 100)).toBe('square')
  })
})

describe('ratioLabel', () => {
  it('reduces by the greatest common divisor', () => {
    expect(ratioLabel(1024, 1024)).toBe('1:1')
    expect(ratioLabel(1536, 1024)).toBe('3:2')
    expect(ratioLabel(1024, 1536)).toBe('2:3')
    expect(ratioLabel(1920, 1080)).toBe('16:9')
    expect(ratioLabel(1792, 1024)).toBe('7:4')
  })

  it('snaps non-round pixel sizes to a common ratio', () => {
    expect(ratioLabel(1672, 941)).toBe('16:9')
    expect(ratioLabel(1254, 1254)).toBe('1:1')
  })

  it('falls back to 1:1 without a size', () => {
    expect(ratioLabel(0, 0)).toBe('1:1')
  })
})

describe('aspectRatioStyle / formatImageSize', () => {
  it('builds an aspect-ratio value that reserves the space', () => {
    expect(aspectRatioStyle(1536, 1024)).toBe('1536 / 1024')
    expect(aspectRatioStyle(0, 10)).toBe('1 / 1')
  })

  it('formats pixel sizes', () => {
    expect(formatImageSize(1024.4, 768)).toBe('1024 × 768')
  })
})
