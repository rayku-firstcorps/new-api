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

import { estimateImageUsd } from '../lib/image-estimate'

describe('estimateImageUsd', () => {
  const flat = { quota_type: 1, model_price: 0.04 }

  it('multiplies a flat per-request price by the group ratio and the count', () => {
    expect(
      estimateImageUsd({ pricing: flat, groupRatio: 1.5, count: 2 })
    ).toBeCloseTo(0.12)
  })

  it.each([
    ['no pricing entry', undefined, 1],
    ['token-based billing', { quota_type: 0, model_price: 0.04 }, 1],
    ['an expression-billed model', { ...flat, billing_expr: 'p * 2' }, 1],
    ['a tiered billing mode', { ...flat, billing_mode: 'tiered_expr' }, 1],
    ['plugin billing variants', { ...flat, billing_plugin_variants: [{}] }, 1],
    ['a missing price', { quota_type: 1 }, 1],
    ['a zero price', { quota_type: 1, model_price: 0 }, 1],
    ['an unknown group ratio', flat, undefined],
  ])('is unknown (null, never 0) for %s', (_name, pricing, ratio) => {
    expect(
      estimateImageUsd({ pricing, groupRatio: ratio, count: 1 })
    ).toBeNull()
  })

  it('is unknown for an invalid count', () => {
    expect(
      estimateImageUsd({ pricing: flat, groupRatio: 1, count: 0 })
    ).toBeNull()
  })
})
