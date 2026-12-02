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
import { beforeEach, describe, expect, it, vi } from 'vitest'

import { fetchRecommendedStart } from '../api'

const get = vi.hoisted(() => vi.fn())

vi.mock('@/lib/api', () => ({ api: { get, put: vi.fn() } }))

beforeEach(() => get.mockReset())

describe('fetchRecommendedStart', () => {
  it('returns the recommendation from the promotion reward response', async () => {
    get.mockResolvedValue({ data: { data: { recommended_start: 'images' } } })

    await expect(fetchRecommendedStart()).resolves.toBe('images')
    expect(get).toHaveBeenCalledWith('/api/user/self/promotion-reward')
  })

  it('resolves to no recommendation when the request fails', async () => {
    get.mockRejectedValueOnce(new Error('network'))

    await expect(fetchRecommendedStart()).resolves.toBeUndefined()
  })

  it('resolves to no recommendation for an unknown value', async () => {
    get.mockResolvedValue({ data: { data: { recommended_start: 'billing' } } })

    await expect(fetchRecommendedStart()).resolves.toBeUndefined()
  })
})
