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

import { imageAccess, subscriptionsHaveQuota } from '../lib/image-access'

describe('imageAccess', () => {
  it('is loading while the session resolves, whatever else is known', () => {
    expect(
      imageAccess({ loading: true, signedIn: false, hasQuota: false })
    ).toBe('loading')
    expect(imageAccess({ loading: true, signedIn: true, hasQuota: true })).toBe(
      'loading'
    )
  })

  it('is signed_out without a session, even with "quota"', () => {
    expect(
      imageAccess({ loading: false, signedIn: false, hasQuota: true })
    ).toBe('signed_out')
  })

  it('is no_quota for a signed-in user without credits and ok otherwise', () => {
    expect(
      imageAccess({ loading: false, signedIn: true, hasQuota: false })
    ).toBe('no_quota')
    expect(
      imageAccess({ loading: false, signedIn: true, hasQuota: true })
    ).toBe('ok')
  })
})

describe('subscriptionsHaveQuota', () => {
  const sub = (amount_total: number, amount_used: number) => ({
    subscription: { amount_total, amount_used },
  })

  it('is true when an active subscription has quota left', () => {
    expect(subscriptionsHaveQuota([sub(100, 40)])).toBe(true)
    expect(subscriptionsHaveQuota([sub(100, 100), sub(10, 1)])).toBe(true)
  })

  it('treats a total of 0 as unlimited', () => {
    expect(subscriptionsHaveQuota([sub(0, 12345)])).toBe(true)
  })

  it('is false when every subscription is used up or there is none', () => {
    expect(subscriptionsHaveQuota([sub(100, 100), sub(5, 9)])).toBe(false)
    expect(subscriptionsHaveQuota([])).toBe(false)
    expect(subscriptionsHaveQuota(null)).toBe(false)
    expect(subscriptionsHaveQuota(undefined)).toBe(false)
    expect(subscriptionsHaveQuota([{ subscription: null }])).toBe(false)
  })
})
