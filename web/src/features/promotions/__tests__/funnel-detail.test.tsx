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
import { cleanup, render, screen } from '@testing-library/react'
import { afterEach, describe, expect, test, vi } from 'vitest'

import { getPromotionFunnel } from '../api'
import { PromotionFunnelDetail } from '../components/promotion-funnel'

vi.mock('../api', () => ({ getPromotionFunnel: vi.fn() }))

function renderDetail(open: boolean) {
  const client = new QueryClient({
    defaultOptions: { queries: { retry: false } },
  })
  return render(
    <QueryClientProvider client={client}>
      <PromotionFunnelDetail id={7} open={open} />
    </QueryClientProvider>
  )
}

afterEach(() => {
  cleanup()
  vi.clearAllMocks()
})

describe('PromotionFunnelDetail', () => {
  test('a closed detail view requests nothing, so the list stays free of funnel calls', () => {
    renderDetail(false)
    expect(getPromotionFunnel).not.toHaveBeenCalled()
  })

  test('opening the detail view loads the funnel for that link once', async () => {
    vi.mocked(getPromotionFunnel).mockResolvedValue({
      success: true,
      data: {
        clicks: 10,
        registrations: 4,
        image_users: 2,
        paid_users: 1,
        start_choices: {},
      },
    } as never)
    renderDetail(true)
    expect(await screen.findByText('2 (50%)')).toBeInTheDocument()
    expect(getPromotionFunnel).toHaveBeenCalledTimes(1)
    expect(getPromotionFunnel).toHaveBeenCalledWith(7)
  })
})
