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
import { AxiosError } from 'axios'
import type { ReactNode } from 'react'
import { afterEach, describe, expect, it, vi } from 'vitest'

import { api } from '@/lib/api'
import { useAuthStore, type AuthUser } from '@/stores/auth-store'

import { ImagesGalleryPage } from '../gallery-page'
import { ImagesStudioPage } from '../studio-page'

// The reward banner has its own tests; here it only has to be mounted by the frame.
vi.mock('@/features/promotions/components/promotion-reward-banner', () => ({
  PromotionRewardBanner: () => <div data-testid='reward-banner' />,
}))

vi.mock('@tanstack/react-router', () => ({
  Link: (props: {
    to: string
    search?: { redirect?: string }
    className?: string
    children?: ReactNode
  }) => (
    <a
      href={props.to}
      data-redirect={props.search?.redirect}
      className={props.className}
    >
      {props.children}
    </a>
  ),
  useNavigate: () => vi.fn(),
  useRouterState: (opts: {
    select: (s: { location: { href: string; searchStr: string } }) => unknown
  }) => opts.select({ location: { href: '/images?use=tpl_1', searchStr: '' } }),
}))

vi.mock('@/components/layout', () => ({
  PublicLayout: (props: { children: ReactNode }) => <div>{props.children}</div>,
}))

vi.mock('@/features/errors/not-found-error', () => ({
  NotFoundError: () => <div data-testid='not-found' />,
}))

const user = (quota: number): AuthUser => ({
  id: 1,
  username: 'u',
  role: 1,
  quota,
})

function setAuth(
  u: AuthUser | null,
  bootstrap: 'checking' | 'complete' = 'complete'
) {
  useAuthStore.setState((s) => ({
    auth: { ...s.auth, user: u, bootstrapState: bootstrap },
  }))
}

function stubApi(config: 'ok' | 'disabled', subscriptions: number[] = []) {
  vi.spyOn(api, 'get').mockImplementation(async (url: string) => {
    if (url === '/api/images/config') {
      if (config === 'disabled') {
        const error = new AxiosError('Not Found')
        error.response = {
          status: 404,
          data: { success: false, code: 'IMAGE_MODULE_DISABLED' },
          statusText: '',
          headers: {},
          config: {} as never,
        }
        throw error
      }
      return { data: { success: true, data: { models: [] } } }
    }
    if (url === '/api/image-generation/templates') {
      return {
        data: {
          success: true,
          data: { items: [], page: 1, page_size: 40, total: 0 },
        },
      }
    }
    if (url === '/api/subscription/self') {
      return {
        data: {
          success: true,
          data: {
            subscriptions: subscriptions.map((left) => ({
              subscription: { amount_total: 100, amount_used: 100 - left },
            })),
          },
        },
      }
    }
    throw new Error(`Unexpected GET ${url}`)
  })
}

function renderPage(ui: ReactNode) {
  const client = new QueryClient({
    defaultOptions: { queries: { retry: false } },
  })
  return render(<QueryClientProvider client={client}>{ui}</QueryClientProvider>)
}

afterEach(() => setAuth(null, 'checking'))

describe('studio page skeleton', () => {
  it('shows the title, the gallery link and the composer and canvas regions', async () => {
    stubApi('ok')
    setAuth(user(1000))
    renderPage(<ImagesStudioPage />)
    expect(
      screen.getByRole('heading', { level: 1, name: 'Images' })
    ).toBeInTheDocument()
    expect(screen.getByRole('link', { name: 'Gallery' })).toHaveAttribute(
      'href',
      '/images/gallery'
    )
    expect(screen.getByRole('region', { name: 'Composer' })).toBeInTheDocument()
    expect(screen.getByRole('region', { name: 'Canvas' })).toBeInTheDocument()
    expect(screen.getByTestId('reward-banner')).toBeInTheDocument()
    await waitFor(() =>
      expect(api.get).toHaveBeenCalledWith(
        '/api/images/config',
        expect.anything()
      )
    )
    expect(screen.queryByRole('alert')).toBeNull()
  })

  it('asks a signed-out visitor to sign in and sends them back to this page afterwards', () => {
    stubApi('ok')
    setAuth(null)
    renderPage(<ImagesStudioPage />)
    const link = screen.getByRole('link', { name: 'Sign in' })
    expect(link).toHaveAttribute('href', '/sign-in')
    expect(link).toHaveAttribute('data-redirect', '/images?use=tpl_1')
    expect(screen.getByText('Sign in to generate images')).toBeInTheDocument()
  })

  it('asks a user without credits to add credits', async () => {
    stubApi('ok', [])
    setAuth(user(0))
    renderPage(<ImagesStudioPage />)
    expect(await screen.findByText('No credits left')).toBeInTheDocument()
    expect(screen.getByRole('link', { name: 'Add credits' })).toHaveAttribute(
      'href',
      '/wallet'
    )
  })

  it('shows a busy placeholder while the session resolves', () => {
    stubApi('ok')
    setAuth(null, 'checking')
    const view = renderPage(<ImagesStudioPage />)
    expect(view.container.querySelector('[aria-busy="true"]')).not.toBeNull()
    expect(screen.queryByRole('link', { name: 'Sign in' })).toBeNull()
  })

  it('shows the not-found page when the module is switched off', async () => {
    stubApi('disabled')
    setAuth(user(1000))
    renderPage(<ImagesStudioPage />)
    expect(await screen.findByTestId('not-found')).toBeInTheDocument()
    expect(screen.queryByRole('heading', { name: 'Images' })).toBeNull()
  })
})

describe('gallery page frame', () => {
  it('shows the title, the canvas link and the gallery region', () => {
    stubApi('ok')
    setAuth(user(1000))
    renderPage(<ImagesGalleryPage search={{ tab: 'mine' }} />)
    expect(
      screen.getByRole('heading', { level: 1, name: 'Gallery' })
    ).toBeInTheDocument()
    expect(
      screen.getByRole('link', { name: 'Create on canvas' })
    ).toHaveAttribute('href', '/images')
    expect(
      screen.getByRole('region', { name: 'Image gallery' })
    ).toBeInTheDocument()
  })

  it('renders "Create on canvas" as an outlined button link with a trailing arrow', () => {
    stubApi('ok')
    setAuth(null)
    renderPage(<ImagesGalleryPage search={{}} />)
    const link = screen.getByRole('link', { name: 'Create on canvas' })
    expect(link).toHaveClass('border-border', 'bg-card', 'h-8')
    expect(link).not.toHaveClass('underline-offset-4')
    expect(link.querySelector('svg[data-icon="inline-end"]')).not.toBeNull()
  })

  it('lets a signed-out visitor browse the showcase without a sign-in prompt', () => {
    stubApi('ok')
    setAuth(null)
    renderPage(<ImagesGalleryPage search={{}} />)
    expect(
      screen.getByRole('region', { name: 'Image gallery' })
    ).toBeInTheDocument()
    expect(screen.getByRole('tab', { name: 'Showcase' })).toBeInTheDocument()
    expect(screen.queryByRole('link', { name: 'Sign in' })).toBeNull()
  })

  it('shows the not-found page when the module is switched off', async () => {
    stubApi('disabled')
    setAuth(null)
    renderPage(<ImagesGalleryPage search={{}} />)
    expect(await screen.findByTestId('not-found')).toBeInTheDocument()
  })
})
