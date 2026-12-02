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
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { cleanup, render, screen, waitFor } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest'

import { useAuthStore, type AuthUser } from '@/stores/auth-store'

import { getSelfPromotionReward } from '../api'
import { PromotionRewardBanner } from '../components/promotion-reward-banner'

vi.mock('../api', () => ({
  getSelfPromotionReward: vi.fn(),
  claimSelfPromotionReward: vi.fn(),
}))
const routerState = vi.hoisted(() => ({ pathname: '/dashboard' }))
vi.mock('@tanstack/react-router', () => ({
  useRouter: () => ({ navigate: vi.fn() }),
  useRouterState: (options: {
    select: (state: { location: { pathname: string } }) => unknown
  }) => options.select({ location: { pathname: routerState.pathname } }),
}))
vi.mock('@/lib/api', () => ({ getSelf: vi.fn() }))

function pendingReward(overrides: Record<string, unknown> = {}) {
  return {
    success: true,
    data: {
      has_pending_reward: true,
      activity_type: 'trial_coupon',
      reward_status: 'pending_email',
      reward_quota: 2500000,
      reward_amount: 5,
      requires_email_binding: true,
      email_bound: false,
      email_domain_allowed: false,
      allowed_email_domains: ['gmail.com'],
      promotion_code: 'ad1',
      banner: {
        title: 'Claim your coupon',
        content_format: 'plain_text',
        content: 'Bind an email',
        image_url: '',
        image_position: 'right',
        primary_button: '',
        secondary_button: '',
      },
      ...overrides,
    },
  }
}

function renderBanner() {
  const client = new QueryClient({
    defaultOptions: { queries: { retry: false } },
  })
  return render(
    <QueryClientProvider client={client}>
      <PromotionRewardBanner />
    </QueryClientProvider>
  )
}

beforeEach(() => {
  vi.mocked(getSelfPromotionReward).mockReset()
  routerState.pathname = '/dashboard'
  window.sessionStorage.clear()
})

afterEach(() => {
  cleanup()
  useAuthStore.getState().auth.setUser(null)
})

describe('PromotionRewardBanner', () => {
  test('a signed-out visitor makes no request and sees nothing', () => {
    renderBanner()
    expect(getSelfPromotionReward).not.toHaveBeenCalled()
    expect(screen.queryByRole('dialog')).toBeNull()
  })

  test('a signed-in user with a pending trial coupon sees the banner title', async () => {
    useAuthStore.getState().auth.setUser({ id: 1 } as AuthUser)
    vi.mocked(getSelfPromotionReward).mockResolvedValue(
      pendingReward() as Awaited<ReturnType<typeof getSelfPromotionReward>>
    )
    renderBanner()
    expect(await screen.findByText('Claim your coupon')).toBeTruthy()
  })

  test('a signed-in user without a pending reward sees nothing', async () => {
    useAuthStore.getState().auth.setUser({ id: 1 } as AuthUser)
    vi.mocked(getSelfPromotionReward).mockResolvedValue(
      pendingReward({
        has_pending_reward: false,
      }) as Awaited<ReturnType<typeof getSelfPromotionReward>>
    )
    renderBanner()
    await waitFor(() => expect(getSelfPromotionReward).toHaveBeenCalled())
    expect(screen.queryByRole('dialog')).toBeNull()
  })

  test('does not cover the onboarding chooser', async () => {
    routerState.pathname = '/onboarding'
    useAuthStore.getState().auth.setUser({ id: 1 } as AuthUser)
    vi.mocked(getSelfPromotionReward).mockResolvedValue(
      pendingReward() as Awaited<ReturnType<typeof getSelfPromotionReward>>
    )
    renderBanner()
    await waitFor(() => expect(getSelfPromotionReward).toHaveBeenCalled())
    expect(screen.queryByRole('dialog')).toBeNull()
  })

  test('stays closed after Later, across a remount, for the same user only', async () => {
    useAuthStore.getState().auth.setUser({ id: 1 } as AuthUser)
    vi.mocked(getSelfPromotionReward).mockResolvedValue(
      pendingReward() as Awaited<ReturnType<typeof getSelfPromotionReward>>
    )
    const first = renderBanner()
    await userEvent.click(await screen.findByRole('button', { name: 'Later' }))
    expect(screen.queryByRole('dialog')).toBeNull()
    first.unmount()

    renderBanner()
    await waitFor(() => expect(getSelfPromotionReward).toHaveBeenCalledTimes(2))
    expect(screen.queryByRole('dialog')).toBeNull()
    cleanup()

    useAuthStore.getState().auth.setUser({ id: 2 } as AuthUser)
    renderBanner()
    expect(await screen.findByText('Claim your coupon')).toBeTruthy()
  })
})
