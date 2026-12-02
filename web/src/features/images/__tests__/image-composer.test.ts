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
  autoGrowHeight,
  counterState,
  firstInvalidField,
  newIdempotencyKey,
} from '../lib/image-composer'

describe('firstInvalidField', () => {
  it('returns the first invalid field in the visual order of the composer', () => {
    expect(firstInvalidField({})).toBeNull()
    expect(
      firstInvalidField({
        count: 'count_out_of_range',
        prompt: 'prompt_required',
      })
    ).toBe('prompt')
    expect(
      firstInvalidField({
        prompt: 'prompt_required',
        sourceRef: 'source_unsupported',
      })
    ).toBe('sourceRef')
    expect(
      firstInvalidField({
        model: 'model_unavailable',
        size: 'size_unsupported',
      })
    ).toBe('model')
  })
})

describe('counterState', () => {
  it('is near from 80% of the limit and over above it', () => {
    expect(counterState(10, 100)).toBe('ok')
    expect(counterState(79, 100)).toBe('ok')
    expect(counterState(80, 100)).toBe('near')
    expect(counterState(100, 100)).toBe('near')
    expect(counterState(101, 100)).toBe('over')
    expect(counterState(5, 0)).toBe('over')
  })
})

describe('autoGrowHeight', () => {
  const base = { lineHeight: 20, chrome: 10, minRows: 2, maxRows: 6 }
  it('stays between the minimum and the maximum rows and flags scrolling past the maximum', () => {
    expect(autoGrowHeight({ ...base, scrollHeight: 20 })).toEqual({
      height: 50,
      scroll: false,
    })
    expect(autoGrowHeight({ ...base, scrollHeight: 90 })).toEqual({
      height: 90,
      scroll: false,
    })
    expect(autoGrowHeight({ ...base, scrollHeight: 500 })).toEqual({
      height: 130,
      scroll: true,
    })
  })
})

describe('newIdempotencyKey', () => {
  it('returns distinct v4 UUIDs', () => {
    const a = newIdempotencyKey()
    const b = newIdempotencyKey()
    expect(a).toMatch(
      /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/
    )
    expect(a).not.toBe(b)
  })
})
