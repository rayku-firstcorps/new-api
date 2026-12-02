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
import { render, screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { AxiosError } from 'axios'
import type { ReactNode } from 'react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

import { api } from '@/lib/api'
import { useAuthStore, type AuthUser } from '@/stores/auth-store'

import { ImagesGalleryPage } from '../gallery-page'
import type { GallerySearch } from '../lib/search'

const router = vi.hoisted(() => ({
  navigate: vi.fn(),
  searchStr: '',
}))
const sonner = vi.hoisted(() => ({
  toast: { error: vi.fn(), success: vi.fn() },
}))

// The reward banner (needs a real router) has its own tests.
vi.mock('@/features/promotions/components/promotion-reward-banner', () => ({
  PromotionRewardBanner: () => null,
}))

vi.mock('sonner', () => sonner)
vi.mock('@tanstack/react-router', () => ({
  Link: (props: {
    to: string
    search?: Record<string, string>
    className?: string
    children?: ReactNode
  }) => {
    const query = props.search ? `?${new URLSearchParams(props.search)}` : ''
    return (
      <a href={`${props.to}${query}`} className={props.className}>
        {props.children}
      </a>
    )
  },
  useNavigate: () => router.navigate,
  useRouterState: (opts: {
    select: (s: { location: { href: string; searchStr: string } }) => unknown
  }) =>
    opts.select({
      location: { href: '/images/gallery', searchStr: router.searchStr },
    }),
}))
vi.mock('@/components/layout', () => ({
  PublicLayout: (props: { children: ReactNode }) => <div>{props.children}</div>,
}))
vi.mock('@/features/errors/not-found-error', () => ({
  NotFoundError: () => <div data-testid='not-found' />,
}))

const A = 'img_aaaaaaaaaaaaaaaaaaaa'
const B = 'img_bbbbbbbbbbbbbbbbbbbb'
const UPLOAD = 'img_cccccccccccccccccccc'
const PROMPT_A = 'A red kite over a quiet harbour'
const PROMPT_B = 'A blue door in a white wall'

const own = (
  id: string,
  prompt: string,
  over: Record<string, unknown> = {}
) => ({
  public_id: id,
  kind: 'generate',
  prompt,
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
  ...over,
})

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

const png = () =>
  new Blob([new Uint8Array([0x89, 0x50])], { type: 'image/png' })

const user = (): AuthUser => ({ id: 1, username: 'u', role: 1, quota: 1000 })

function setAuth(u: AuthUser | null) {
  useAuthStore.setState((s) => ({
    auth: { ...s.auth, user: u, bootstrapState: 'complete' },
  }))
}

type Stub = {
  mine?: Record<string, unknown>[]
  detail?: 'not_found'
}

function stubApi(stub: Stub = {}) {
  const get = vi.spyOn(api, 'get').mockImplementation(async (url: string) => {
    if (url === '/api/images/config') {
      return {
        data: {
          success: true,
          data: {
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
          },
        },
      }
    }
    if (url === '/api/image-generation/templates') {
      return {
        data: {
          success: true,
          data: { items: [template], page: 1, page_size: 40, total: 1 },
        },
      }
    }
    if (url === '/api/images') {
      return {
        data: {
          success: true,
          data: { items: stub.mine ?? [], next_cursor: null },
        },
      }
    }
    if (/^\/api\/images\/img_[a-z0-9]{20}\/(file|thumb)$/.test(url)) {
      return { data: png() }
    }
    if (url.startsWith('/api/images/img_') && stub.detail === 'not_found') {
      const error = new AxiosError('Not Found')
      error.response = {
        status: 404,
        data: { success: false, code: 'IMAGE_NOT_FOUND' },
        statusText: '',
        headers: {},
        config: {} as never,
      }
      throw error
    }
    throw new Error(`Unexpected GET ${url}`)
  })
  return get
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

const listRequests = (get: ReturnType<typeof stubApi>) =>
  get.mock.calls.filter((call) => call[0] === '/api/images')

beforeEach(() => {
  URL.createObjectURL = vi.fn(() => 'blob:test/1')
  URL.revokeObjectURL = vi.fn()
  router.searchStr = ''
})

afterEach(() => {
  setAuth(null)
  useAuthStore.setState((s) => ({
    auth: { ...s.auth, bootstrapState: 'checking' },
  }))
})

describe('gallery tabs and URL', () => {
  it('shows the showcase with the prompt under the picture and no owner actions for a visitor', async () => {
    stubApi()
    setAuth(null)
    renderPage()
    const card = await screen.findByRole('article', {
      name: /A lighthouse at dusk/,
    })
    expect(within(card).getByText(template.prompt)).toBeInTheDocument()
    expect(within(card).queryByRole('button', { name: 'Favorite' })).toBeNull()
    expect(screen.queryByRole('button', { name: 'Select' })).toBeNull()
    expect(screen.getByRole('tab', { name: 'Showcase' })).toHaveAttribute(
      'aria-selected',
      'true'
    )
  })

  it('writes tab=mine when My images is chosen and leaves it out for the showcase', async () => {
    stubApi()
    setAuth(user())
    const view = renderPage()
    await userEvent.click(screen.getByRole('tab', { name: 'My images' }))
    expect(router.navigate).toHaveBeenLastCalledWith({
      to: '/images/gallery',
      search: expect.objectContaining({ tab: 'mine' }),
      replace: true,
    })

    view.unmount()
    renderPage({ tab: 'mine' })
    await userEvent.click(screen.getByRole('tab', { name: 'Showcase' }))
    const last = router.navigate.mock.lastCall?.[0] as { search: GallerySearch }
    expect(last.search.tab).toBeUndefined()
  })

  it('sends no My images request for a signed-out visitor and asks them to sign in', async () => {
    const get = stubApi()
    setAuth(null)
    renderPage({ tab: 'mine' })
    expect(
      await screen.findByText('Sign in to see your images')
    ).toBeInTheDocument()
    expect(screen.getByRole('link', { name: 'Sign in' })).toHaveAttribute(
      'href',
      '/sign-in?redirect=%2Fimages%2Fgallery'
    )
    expect(listRequests(get)).toHaveLength(0)
  })

  it('sends the filters from the URL to the server and hides uploads', async () => {
    const get = stubApi({
      mine: [
        own(A, PROMPT_A),
        own(UPLOAD, '', { kind: 'upload' }),
        own(B, PROMPT_B, { kind: 'edit' }),
      ],
    })
    setAuth(user())
    renderPage({ tab: 'mine', fav: true, model: 'gpt-image-2', sort: 'oldest' })
    expect(
      await screen.findByRole('article', { name: /A red kite/ })
    ).toBeInTheDocument()
    expect(
      screen.getByRole('article', { name: /A blue door/ })
    ).toBeInTheDocument()
    expect(screen.getAllByRole('article')).toHaveLength(2)
    const params = listRequests(get)[0]?.[1]?.params
    expect(params).toMatchObject({
      favorite: true,
      model: 'gpt-image-2',
      sort: 'oldest',
    })
  })

  it('puts the search text in the URL after the user pauses typing', async () => {
    stubApi()
    setAuth(null)
    renderPage()
    await userEvent.type(
      screen.getByRole('searchbox', { name: 'Search prompts' }),
      'kite'
    )
    await waitFor(() =>
      expect(router.navigate).toHaveBeenCalledWith({
        to: '/images/gallery',
        search: expect.objectContaining({ q: 'kite' }),
        replace: true,
      })
    )
  })
})

describe('the image popup', () => {
  it('rewrites the address when ?image= is not an image reference', async () => {
    stubApi()
    setAuth(null)
    router.searchStr = '?image=%3Cscript%3E'
    renderPage()
    await waitFor(() => expect(router.navigate).toHaveBeenCalled())
    const call = router.navigate.mock.calls[0]?.[0] as {
      search: GallerySearch
      replace: boolean
    }
    expect(call.replace).toBe(true)
    expect(call.search.image).toBeUndefined()
  })

  it('opens a showcase image with links that carry only its id and no owner actions', async () => {
    stubApi()
    setAuth(null)
    renderPage({ image: 'tpl_1' })
    const dialog = await screen.findByRole('dialog', { name: 'Image details' })
    expect(
      await within(dialog).findByRole('region', { name: 'Full prompt' })
    ).toHaveTextContent(template.prompt)
    expect(
      within(dialog).getByRole('link', { name: 'Edit on canvas' })
    ).toHaveAttribute('href', '/images?edit=tpl_1')
    expect(
      within(dialog).getByRole('link', { name: 'Use this prompt' })
    ).toHaveAttribute('href', '/images?use=tpl_1')
    expect(within(dialog).queryByRole('button', { name: 'Delete' })).toBeNull()
    expect(
      within(dialog).queryByRole('button', { name: 'Favorite' })
    ).toBeNull()
    expect(within(dialog).queryByText('Cost')).toBeNull()
  })

  it('shows a dash, not zero, for an own image without a known cost', async () => {
    stubApi({ mine: [own(A, PROMPT_A, { quota: null })] })
    setAuth(user())
    renderPage({ tab: 'mine', image: A })
    const dialog = await screen.findByRole('dialog', { name: 'Image details' })
    const cost = (await within(dialog).findByText('Cost')).parentElement
    expect(cost).toHaveTextContent('—')
  })

  it('says the image is gone and closes when the server does not know it', async () => {
    stubApi({ detail: 'not_found' })
    setAuth(user())
    renderPage({ tab: 'mine', image: A })
    await waitFor(() =>
      expect(sonner.toast.error).toHaveBeenCalledWith(
        'Image not found or no longer available'
      )
    )
    const call = router.navigate.mock.lastCall?.[0] as { search: GallerySearch }
    expect(call.search.image).toBeUndefined()
  })

  it('walks the loaded list with the arrow keys', async () => {
    stubApi({ mine: [own(A, PROMPT_A), own(B, PROMPT_B)] })
    setAuth(user())
    renderPage({ tab: 'mine', image: A })
    const dialog = await screen.findByRole('dialog', { name: 'Image details' })
    await waitFor(() =>
      expect(
        within(dialog).getByRole('button', { name: 'Next image' })
      ).toBeEnabled()
    )
    await userEvent.keyboard('{ArrowRight}')
    expect(router.navigate).toHaveBeenLastCalledWith({
      to: '/images/gallery',
      search: expect.objectContaining({ image: B }),
      replace: true,
    })
  })
})

describe('deleting images', () => {
  it('asks first and only then sends the delete request', async () => {
    stubApi({ mine: [own(A, PROMPT_A), own(B, PROMPT_B)] })
    const post = vi
      .spyOn(api, 'post')
      .mockResolvedValue({ data: { success: true } })
    setAuth(user())
    renderPage({ tab: 'mine' })
    await screen.findByRole('article', { name: /A red kite/ })

    await userEvent.click(screen.getByRole('button', { name: 'Select' }))
    await userEvent.click(
      screen.getByRole('button', { name: /Select image: A red kite/ })
    )
    await userEvent.click(
      within(screen.getByRole('region', { name: 'Selection' })).getByRole(
        'button',
        { name: 'Delete' }
      )
    )

    const confirm = await screen.findByRole('alertdialog')
    expect(within(confirm).getByText('Delete 1 image(s)?')).toBeInTheDocument()
    expect(post).not.toHaveBeenCalled()

    await userEvent.click(
      within(confirm).getByRole('button', { name: 'Delete' })
    )
    await waitFor(() =>
      expect(post).toHaveBeenCalledWith('/api/images/delete', { ids: [A] })
    )
  })

  it('does nothing when the confirmation is cancelled', async () => {
    stubApi({ mine: [own(A, PROMPT_A)] })
    const post = vi.spyOn(api, 'post')
    setAuth(user())
    renderPage({ tab: 'mine', image: A })
    const dialog = await screen.findByRole('dialog', { name: 'Image details' })
    await userEvent.click(
      await within(dialog).findByRole('button', { name: 'Delete' })
    )
    const confirm = await screen.findByRole('alertdialog')
    await userEvent.click(
      within(confirm).getByRole('button', { name: 'Cancel' })
    )
    await waitFor(() => expect(screen.queryByRole('alertdialog')).toBeNull())
    expect(post).not.toHaveBeenCalled()
  })
})
