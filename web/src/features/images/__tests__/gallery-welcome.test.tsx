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
import { render, screen, waitFor } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import type { ReactNode } from 'react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

import { api } from '@/lib/api'
import { useAuthStore, type AuthUser } from '@/stores/auth-store'

import { ImagesGalleryPage } from '../gallery-page'
import type { GallerySearch } from '../lib/search'

const router = vi.hoisted(() => ({ navigate: vi.fn() }))
const track = vi.hoisted(() => vi.fn())

// The reward banner (needs a real router) has its own tests.
vi.mock('@/features/promotions/components/promotion-reward-banner', () => ({
  PromotionRewardBanner: () => null,
}))

vi.mock('sonner', () => ({ toast: { error: vi.fn(), success: vi.fn() } }))
vi.mock('@/lib/analytics', async (importOriginal) => ({
  ...(await importOriginal<typeof import('@/lib/analytics')>()),
  trackFeature: track,
}))
vi.mock('@tanstack/react-router', () => ({
  Link: (props: {
    to: string
    className?: string
    onClick?: () => void
    children?: ReactNode
  }) => (
    <a href={props.to} className={props.className} onClick={props.onClick}>
      {props.children}
    </a>
  ),
  useNavigate: () => router.navigate,
  useRouterState: (opts: {
    select: (s: { location: { href: string; searchStr: string } }) => unknown
  }) =>
    opts.select({ location: { href: '/images/gallery', searchStr: '' } }),
}))
vi.mock('@/components/layout', () => ({
  PublicLayout: (props: { children: ReactNode }) => <div>{props.children}</div>,
}))
vi.mock('@/features/errors/not-found-error', () => ({
  NotFoundError: () => <div data-testid='not-found' />,
}))

const template = {
  id: 1,
  title: 'Harbour',
  prompt: 'A lighthouse at dusk with a long warm shadow',
  image_url: '/image-samples/harbour.webp',
  width: 1536,
  height: 1024,
  model: 'gpt-image-2',
  created_at: 1_790_000_000,
}

const ownImage = {
  public_id: 'img_aaaaaaaaaaaaaaaaaaaa',
  kind: 'generate',
  prompt: 'A red kite over a quiet harbour',
  model: 'gpt-image-2',
  size: '1024x1024',
  quality: 'high',
  width: 1024,
  height: 1024,
  format: 'png',
  favorite: false,
  quota: 500000,
  source_refs: [],
  created_at: 1_790_000_000,
}

/** $3 at 500,000 units per dollar: the production sign-up gift. */
const GIFT = 1_500_000

const member = (quota: number, setting?: AuthUser['setting']): AuthUser => ({
  id: 7,
  username: 'u',
  role: 1,
  quota,
  group: 'default',
  setting,
})

function setAuth(u: AuthUser | null) {
  useAuthStore.setState((s) => ({
    auth: { ...s.auth, user: u, bootstrapState: 'complete' },
  }))
}

function stubApi(stub: { mine?: unknown[]; price?: number | null } = {}) {
  const ok = (data: unknown) => ({ data: { success: true, data } })
  vi.spyOn(api, 'get').mockImplementation(async (url: string) => {
    if (url === '/api/images/config') {
      return ok({
        models: [
          {
            model: 'gpt-image-2',
            sizes: ['1024x1024'],
            qualities: ['high'],
            max_n: 2,
            supports_edit: true,
          },
        ],
        showcase_hosts: [],
      })
    }
    if (url === '/api/image-generation/templates') {
      return ok({ items: [template], page: 1, page_size: 40, total: 1 })
    }
    if (url === '/api/images') {
      return ok({ items: stub.mine ?? [], next_cursor: null })
    }
    if (url === '/api/user/self/groups') {
      return ok({ default: { desc: 'Default', ratio: 1 } })
    }
    if (url === '/api/user/models') return ok(['gpt-image-2'])
    if (url === '/api/subscription/self') return ok({ subscriptions: [] })
    if (url === '/api/pricing') {
      const price = stub.price === undefined ? 0.04 : stub.price
      return {
        data: {
          success: true,
          data: price === null ? [] : [
            { model_name: 'gpt-image-2', quota_type: 1, model_price: price },
          ],
          group_ratio: { default: 1 },
        },
      }
    }
    throw new Error(`Unexpected GET ${url}`)
  })
  return vi.spyOn(api, 'put').mockResolvedValue({ data: { success: true } })
}

function renderPage(search: GallerySearch = {}) {
  const client = new QueryClient({
    defaultOptions: { queries: { retry: false }, mutations: { retry: false } },
  })
  return render(
    <QueryClientProvider client={client}>
      <ImagesGalleryPage search={search} />
    </QueryClientProvider>
  )
}

const panel = () => screen.queryByRole('region', { name: 'Make your first image' })

beforeEach(() => {
  window.localStorage.clear()
  window.sessionStorage.clear()
  track.mockClear()
  router.navigate.mockClear()
  URL.createObjectURL = vi.fn(() => 'blob:test/1')
  URL.revokeObjectURL = vi.fn()
})
afterEach(() => {
  vi.restoreAllMocks()
  useAuthStore.setState((s) => ({
    auth: { ...s.auth, user: null, bootstrapState: 'checking' },
  }))
})

describe('welcome panel display conditions', () => {
  it('shows the balance and how many images it buys for a new user with a priced model', async () => {
    stubApi()
    setAuth(member(GIFT))
    renderPage()

    expect(await screen.findByRole('region', { name: 'Make your first image' }))
      .toBeInTheDocument()
    expect(await screen.findByText(/about 75 images/)).toBeInTheDocument()
    expect(track).toHaveBeenCalledWith('images.welcome_shown')
    expect(
      track.mock.calls.filter((call) => call[0] === 'images.welcome_shown')
    ).toHaveLength(1)
  })

  it('shows only the balance when the default model has no price', async () => {
    stubApi({ price: null })
    setAuth(member(GIFT))
    renderPage()

    expect(await screen.findByText(/^You have .*\.$/)).toBeInTheDocument()
    expect(screen.queryByText(/about/)).toBeNull()
  })

  it('asks an account without credits to add some, and marks the way back', async () => {
    stubApi()
    setAuth(member(0))
    renderPage()

    expect(
      await screen.findByText('Add credits to start creating')
    ).toBeInTheDocument()
    const add = screen
      .getAllByRole('link', { name: 'Add credits' })
      .find((link) => link.closest('section[aria-labelledby]'))
    expect(add).toBeDefined()
    await userEvent.click(add as HTMLElement)
    expect(window.sessionStorage.getItem('return_to')).toMatch(/^images:\d+$/)
  })

  it('is hidden for a signed-out visitor, who still browses the showcase', async () => {
    stubApi()
    setAuth(null)
    renderPage()

    await screen.findByRole('article', { name: /A lighthouse at dusk/ })
    expect(panel()).toBeNull()
  })

  it('is hidden once the user has images of their own', async () => {
    stubApi({ mine: [ownImage] })
    setAuth(member(GIFT))
    renderPage()

    await screen.findByRole('article', { name: /A lighthouse at dusk/ })
    await waitFor(() =>
      expect(
        vi.mocked(api.get).mock.calls.some((call) => call[0] === '/api/images')
      ).toBe(true)
    )
    await waitFor(() => expect(panel()).toBeNull())
  })

  it('is hidden when the user dismissed it before (server setting)', async () => {
    stubApi()
    setAuth(member(GIFT, JSON.stringify({ images_welcome_dismissed: true })))
    renderPage()

    await screen.findByRole('article', { name: /A lighthouse at dusk/ })
    expect(panel()).toBeNull()
  })

  it('is hidden when the local cache says it was dismissed', async () => {
    stubApi()
    window.localStorage.setItem(
      'images_onboarding:u_7',
      JSON.stringify({ images_welcome_dismissed: true })
    )
    setAuth(member(GIFT))
    renderPage()

    await screen.findByRole('article', { name: /A lighthouse at dusk/ })
    expect(panel()).toBeNull()
  })

  it('is hidden on the My images tab', async () => {
    stubApi()
    setAuth(member(GIFT))
    renderPage({ tab: 'mine' })

    await screen.findByRole('tab', { name: 'My images' })
    expect(panel()).toBeNull()
  })
})

describe('welcome panel actions', () => {
  it('saves the dismissal on the server and in the local cache and hides the panel', async () => {
    const put = stubApi()
    setAuth(member(GIFT))
    renderPage()

    await userEvent.click(await screen.findByRole('button', { name: 'Dismiss' }))

    expect(put).toHaveBeenCalledWith('/api/user/onboarding', {
      images_welcome_dismissed: true,
    })
    expect(
      JSON.parse(window.localStorage.getItem('images_onboarding:u_7') ?? '{}')
    ).toMatchObject({ images_welcome_dismissed: true })
    expect(track).toHaveBeenCalledWith('images.welcome_dismissed')
    await waitFor(() => expect(panel()).toBeNull())
  })

  it('opens the first sample in the popup from Try a sample', async () => {
    stubApi()
    setAuth(member(GIFT))
    renderPage()

    const button = await screen.findByRole('button', { name: 'Try a sample' })
    await waitFor(() => expect(button).toBeEnabled())
    await userEvent.click(button)

    expect(track).toHaveBeenCalledWith('images.welcome_cta')
    expect(router.navigate).toHaveBeenCalledWith(
      expect.objectContaining({
        to: '/images/gallery',
        search: expect.objectContaining({ image: 'tpl_1' }),
      })
    )
  })

  it('still shows the panel and dismisses it when storage is blocked', async () => {
    const put = stubApi()
    setAuth(member(GIFT))
    vi.spyOn(window, 'localStorage', 'get').mockImplementation(() => {
      throw new Error('blocked')
    })
    renderPage()

    await userEvent.click(await screen.findByRole('button', { name: 'Dismiss' }))
    expect(put).toHaveBeenCalledTimes(1)
    await waitFor(() => expect(panel()).toBeNull())
  })
})
