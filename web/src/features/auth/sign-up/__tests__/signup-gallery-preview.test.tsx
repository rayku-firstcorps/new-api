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
import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest'

import { getImageConfig, listShowcase } from '@/features/images/api'
import { getPublicPromotionByCode } from '@/features/promotions/api'
import { useStatus } from '@/hooks/use-status'

import { SignupPromoSection } from '../components/signup-gallery-preview'

vi.mock('@/features/promotions/api', () => ({
  getPublicPromotionByCode: vi.fn(),
}))
vi.mock('@/features/images/api', () => ({
  getImageConfig: vi.fn(),
  listShowcase: vi.fn(),
}))
vi.mock('@/hooks/use-status', () => ({ useStatus: vi.fn() }))
vi.mock('../components/signup-bonus-hint', () => ({
  SignupBonusHint: () => <p>bonus-hint</p>,
}))

const IMAGES_ON = { images: { enabled: true, requireAuth: false } }

function showcaseImage(id: string, thumbUrl = `/image-samples/${id}.webp`) {
  return { id, thumbUrl, url: thumbUrl, width: 512, height: 512 }
}

const THREE_IMAGES = ['tpl_1', 'tpl_2', 'tpl_3'].map((id) =>
  showcaseImage(id, `/image-samples/${id.replace('_', '-')}.webp`)
)

function promotion(overrides: Record<string, unknown> = {}) {
  return {
    success: true,
    message: '',
    data: {
      code: 'ad1',
      landing_title: 'Draw anything',
      activity_type: 'quota_reward',
      display_reward_quota: 500000,
      recommended_start: 'images',
      ...overrides,
    },
  }
}

function mockStatus(modules: unknown = IMAGES_ON) {
  vi.mocked(useStatus).mockReturnValue({
    status: { HeaderNavModules: modules },
    loading: false,
    error: null,
  } as unknown as ReturnType<typeof useStatus>)
}

function mockBackend(
  options: {
    promo?: ReturnType<typeof promotion>
    images?: ReturnType<typeof showcaseImage>[]
  } = {}
) {
  vi.mocked(getPublicPromotionByCode).mockResolvedValue(
    (options.promo ?? promotion()) as never
  )
  vi.mocked(getImageConfig).mockResolvedValue({
    showcaseHosts: ['cdn.example.com'],
  } as never)
  vi.mocked(listShowcase).mockResolvedValue({
    images: options.images ?? THREE_IMAGES,
    nextCursor: null,
    total: null,
  } as never)
}

function renderSection() {
  const client = new QueryClient({
    defaultOptions: { queries: { retry: false } },
  })
  return render(
    <QueryClientProvider client={client}>
      <SignupPromoSection />
    </QueryClientProvider>
  )
}

async function expectOnlyBonusHint() {
  expect(await screen.findByText('bonus-hint')).toBeInTheDocument()
  expect(screen.queryByAltText('Sample image')).not.toBeInTheDocument()
  expect(screen.queryByRole('region')).not.toBeInTheDocument()
}

beforeEach(() => {
  window.history.pushState({}, '', '/sign-up?promotion_code=ad1')
  mockStatus()
  mockBackend()
})

afterEach(() => {
  cleanup()
  vi.clearAllMocks()
  window.localStorage.clear()
  window.history.pushState({}, '', '/')
})

describe('sign-up gallery preview display conditions', () => {
  test('without a promotion code the page is unchanged and nothing is requested', async () => {
    window.history.pushState({}, '', '/sign-up')

    renderSection()

    await expectOnlyBonusHint()
    expect(getPublicPromotionByCode).not.toHaveBeenCalled()
    expect(listShowcase).not.toHaveBeenCalled()
  })

  test('a stored promotion code is used when the URL has none', async () => {
    window.history.pushState({}, '', '/sign-up')
    window.localStorage.setItem(
      'promotion_source',
      JSON.stringify({ code: 'stored1', source_param: 'promo' })
    )

    renderSection()

    expect(await screen.findAllByAltText('Sample image')).toHaveLength(3)
    expect(getPublicPromotionByCode).toHaveBeenCalledWith('stored1')
  })

  test('a code that does not resolve shows only the bonus hint', async () => {
    vi.mocked(getPublicPromotionByCode).mockRejectedValue(new Error('404'))

    renderSection()

    await expectOnlyBonusHint()
    expect(listShowcase).not.toHaveBeenCalled()
  })

  test.each(['none', 'playground', 'coding', 'api', 'unknown'])(
    'a link recommending %s shows only the bonus hint',
    async (start) => {
      mockBackend({ promo: promotion({ recommended_start: start }) })

      renderSection()

      await expectOnlyBonusHint()
      expect(listShowcase).not.toHaveBeenCalled()
    }
  )

  test('a response without recommended_start (older server) shows only the bonus hint', async () => {
    mockBackend({ promo: promotion({ recommended_start: undefined }) })

    renderSection()

    await expectOnlyBonusHint()
  })

  test.each([
    ['off', { images: { enabled: false, requireAuth: false } }],
    ['sign-in only', { images: { enabled: true, requireAuth: true } }],
    ['unset (default off)', {}],
  ])(
    'the images module being %s shows only the bonus hint',
    async (_n, mods) => {
      mockStatus(mods)

      renderSection()

      await expectOnlyBonusHint()
      expect(getPublicPromotionByCode).not.toHaveBeenCalled()
    }
  )

  test('an empty showcase shows only the bonus hint', async () => {
    mockBackend({ images: [] })

    renderSection()

    await expectOnlyBonusHint()
  })

  test('a failing showcase request shows only the bonus hint', async () => {
    vi.mocked(listShowcase).mockRejectedValue(new Error('500'))

    renderSection()

    await expectOnlyBonusHint()
  })

  test('a failing image config request shows only the bonus hint', async () => {
    vi.mocked(getImageConfig).mockRejectedValue(new Error('403'))

    renderSection()

    await expectOnlyBonusHint()
  })

  test('images whose address is not allowed are dropped, and none left hides the block', async () => {
    mockBackend({
      images: [showcaseImage('tpl_9', 'https://evil.example.org/a.webp')],
    })

    renderSection()

    await expectOnlyBonusHint()
  })
})

describe('sign-up gallery preview content', () => {
  test('a gallery link shows its title, three neutral thumbnails and one reward line', async () => {
    renderSection()

    const thumbnails = await screen.findAllByAltText('Sample image')
    expect(thumbnails).toHaveLength(3)
    expect(screen.getByRole('region', { name: 'Draw anything' })).toBeVisible()
    expect(screen.getAllByText(/in free credits/)).toHaveLength(1)
    expect(screen.queryByText('bonus-hint')).not.toBeInTheDocument()
  })

  test('only the first three usable images are shown', async () => {
    mockBackend({
      images: [
        ...THREE_IMAGES,
        showcaseImage('tpl_4', '/image-samples/t4.webp'),
      ],
    })

    renderSection()

    expect(await screen.findAllByAltText('Sample image')).toHaveLength(3)
  })

  test('a link without a title uses the default title', async () => {
    mockBackend({ promo: promotion({ landing_title: '' }) })

    renderSection()

    expect(
      await screen.findByRole('region', {
        name: 'Create AI images · sign up to start',
      })
    ).toBeVisible()
  })

  test('a trial coupon link says the credit is claimed after binding an email', async () => {
    mockBackend({ promo: promotion({ activity_type: 'trial_coupon' }) })

    renderSection()

    expect(
      await screen.findByText(/in trial credits after you bind a common email/)
    ).toBeVisible()
    expect(screen.queryByText(/in free credits/)).not.toBeInTheDocument()
    expect(screen.queryByText('bonus-hint')).not.toBeInTheDocument()
  })

  test('a link with no reward amount falls back to the single bonus hint', async () => {
    mockBackend({ promo: promotion({ display_reward_quota: 0 }) })

    renderSection()

    await screen.findAllByAltText('Sample image')
    expect(screen.getAllByText('bonus-hint')).toHaveLength(1)
    expect(screen.queryByText(/in free credits/)).not.toBeInTheDocument()
  })

  test('while loading, a fixed skeleton row is shown and no bonus hint flashes', async () => {
    vi.mocked(listShowcase).mockReturnValue(new Promise(() => {}))

    renderSection()

    const region = await screen.findByRole('region')
    expect(region).toHaveAttribute('aria-busy', 'true')
    expect(region.querySelectorAll('[data-slot="skeleton"]')).toHaveLength(3)
    await waitFor(() => expect(listShowcase).toHaveBeenCalled())
    expect(screen.queryByText('bonus-hint')).not.toBeInTheDocument()
  })

  test('while the promotion is still resolving no skeleton or title shows, only the usual hint', async () => {
    vi.mocked(getPublicPromotionByCode).mockReturnValue(new Promise(() => {}))

    renderSection()

    expect(await screen.findByText('bonus-hint')).toBeInTheDocument()
    await waitFor(() => expect(getPublicPromotionByCode).toHaveBeenCalled())
    expect(screen.queryByRole('region')).not.toBeInTheDocument()
    expect(document.querySelector('[data-slot="skeleton"]')).toBeNull()
    expect(screen.queryByText('Create AI images · sign up to start')).toBeNull()
  })
})
