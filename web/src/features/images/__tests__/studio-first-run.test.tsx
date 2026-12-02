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

import type { StudioSearch } from '../lib/search'
import { ImagesStudioPage } from '../studio-page'

const navigate = vi.hoisted(() => vi.fn())
const track = vi.hoisted(() => vi.fn())
// The reward banner (needs a real router) has its own tests.
vi.mock('@/features/promotions/components/promotion-reward-banner', () => ({
  PromotionRewardBanner: () => null,
}))

vi.mock('@/lib/analytics', async (importOriginal) => ({
  ...(await importOriginal<typeof import('@/lib/analytics')>()),
  trackFeature: track,
}))
vi.mock('@tanstack/react-router', () => ({
  Link: (props: { to: string; onClick?: () => void; children?: ReactNode }) => (
    <a href={props.to} onClick={props.onClick}>
      {props.children}
    </a>
  ),
  useNavigate: () => navigate,
  useRouterState: (opts: {
    select: (s: { location: { href: string; searchStr: string } }) => unknown
  }) => opts.select({ location: { href: '/images', searchStr: '' } }),
}))
vi.mock('@/components/layout', () => ({
  PublicLayout: (props: { children: ReactNode }) => <div>{props.children}</div>,
}))
vi.mock('@/features/errors/not-found-error', () => ({
  NotFoundError: () => <div data-testid='not-found' />,
}))

const CANVAS = `cnv_${'a'.repeat(20)}`
const JOB = `job_${'a'.repeat(20)}`
const id = (n: number) => `img_${String(n).padStart(20, 'a')}`

const wireImage = (n: number) => ({
  public_id: id(n),
  kind: 'generate',
  prompt: `prompt ${n}`,
  model: 'gpt-image-2',
  size: '1024x1024',
  quality: 'high',
  width: 1024,
  height: 1024,
  format: 'png',
  favorite: false,
  source_refs: [],
  created_at: 1_780_000_000 + n,
})

const wireJob = (patch: Record<string, unknown> = {}) => ({
  public_id: JOB,
  status: 'running',
  kind: 'generate',
  prompt: 'a red kite',
  model: 'gpt-image-2',
  size: '1024x1024',
  quality: 'low',
  n: 1,
  canvas_id: CANVAS,
  created_at: 1_780_000_000,
  result_refs: [],
  ...patch,
})

type Stub = {
  /** Pictures the account already owns. */
  own?: number[]
  price?: number | null
  /** The restored request finishes with this picture. */
  finished?: number
}

function stubApi(stub: Stub = {}) {
  const ok = (data: unknown) => ({ data: { success: true, data } })
  vi.spyOn(api, 'get').mockImplementation(async (url: string) => {
    if (url === '/api/images/config') {
      return ok({
        models: [
          {
            model: 'gpt-image-2',
            sizes: ['1024x1024'],
            qualities: ['low', 'high'],
            max_n: 2,
            supports_edit: true,
          },
        ],
        max_prompt_chars: 1000,
        max_upload_bytes: 1024 * 1024,
      })
    }
    if (url === '/api/user/self/groups') {
      return ok({ default: { desc: 'Default', ratio: 1 } })
    }
    if (url === '/api/user/models') return ok(['gpt-image-2'])
    if (url === '/api/images/canvases/active') {
      return ok({
        canvas: {
          id: CANVAS,
          name: null,
          item_count: 0,
          cover_image_ref: null,
          created_at: 1_780_000_000,
          updated_at: 1_780_000_000,
          last_opened_at: 1_780_000_000,
          version: 1,
          items: [],
        },
      })
    }
    if (url === '/api/images/jobs') {
      return ok({
        items: stub.finished === undefined ? [] : [wireJob()],
      })
    }
    if (url === `/api/images/jobs/${JOB}`) {
      return ok(
        wireJob({
          status: 'succeeded',
          result_refs: [id(stub.finished ?? 1)],
        })
      )
    }
    if (url === '/api/images/links') return ok({ links: [] })
    if (url === '/api/images') {
      return ok({ items: (stub.own ?? []).map(wireImage), next_cursor: null })
    }
    if (url.startsWith('/api/images/img_')) return ok(wireImage(9))
    if (url === '/api/subscription/self') return ok({ subscriptions: [] })
    if (url === '/api/pricing') {
      const price = stub.price === undefined ? 0.04 : stub.price
      return {
        data: {
          success: true,
          data:
            price === null
              ? []
              : [
                  {
                    model_name: 'gpt-image-2',
                    quota_type: 1,
                    model_price: price,
                  },
                ],
          group_ratio: { default: 1 },
        },
      }
    }
    return ok(null)
  })
  return vi.spyOn(api, 'put').mockResolvedValue({ data: { success: true } })
}

const member = (setting?: AuthUser['setting']): AuthUser => ({
  id: 7,
  username: 'u',
  role: 1,
  quota: 1_500_000,
  group: 'default',
  setting,
})

function renderStudio(search: StudioSearch = {}) {
  const client = new QueryClient({
    defaultOptions: { queries: { retry: false } },
  })
  return render(
    <QueryClientProvider client={client}>
      <ImagesStudioPage search={search} />
    </QueryClientProvider>
  )
}

const HINT = /This costs about .+\. Your balance: .+\./

beforeEach(() => {
  window.localStorage.clear()
  track.mockClear()
  useAuthStore.setState((s) => ({
    auth: { ...s.auth, user: member(), bootstrapState: 'complete' },
  }))
})
afterEach(() => {
  vi.restoreAllMocks()
  navigate.mockClear()
  useAuthStore.setState((s) => ({
    auth: { ...s.auth, user: null, bootstrapState: 'checking' },
  }))
})

describe('first-run cost hint', () => {
  it('shows the cost and the balance when a first-time user arrives with a sample prompt', async () => {
    stubApi()
    renderStudio({ use: id(9) })

    expect(await screen.findByText(HINT)).toBeInTheDocument()
    expect(track).toHaveBeenCalledWith('images.intent_used', { kind: 'use' })
  })

  it('is not shown when the studio was opened without a sample', async () => {
    stubApi()
    renderStudio()

    await screen.findByRole('button', { name: 'Generate' })
    expect(screen.queryByText(HINT)).toBeNull()
    expect(track).not.toHaveBeenCalledWith('images.intent_used', expect.anything())
  })

  it('is not shown to a user who already has images', async () => {
    stubApi({ own: [1] })
    renderStudio({ use: id(9) })

    await waitFor(() =>
      expect(
        vi.mocked(api.get).mock.calls.filter((c) => c[0] === '/api/images')
          .length
      ).toBeGreaterThan(0)
    )
    await screen.findByRole('button', { name: 'Generate' })
    await waitFor(() => expect(screen.queryByText(HINT)).toBeNull())
  })

  it('is not shown when the model has no price', async () => {
    stubApi({ price: null })
    renderStudio({ use: id(9) })

    await screen.findByRole('button', { name: 'Generate' })
    await waitFor(() =>
      expect(
        vi.mocked(api.get).mock.calls.some((c) => c[0] === '/api/pricing')
      ).toBe(true)
    )
    expect(screen.queryByText(HINT)).toBeNull()
  })
})

describe('next steps after the first image', () => {
  it('offers three actions once and saves the flag when one is used', async () => {
    const put = stubApi({ finished: 1 })
    renderStudio()

    expect(
      await screen.findByRole('heading', { name: 'Your first image is ready' })
    ).toBeInTheDocument()
    expect(
      screen.getByRole('link', { name: 'Back to the gallery' })
    ).toHaveAttribute('href', '/images/gallery')
    await userEvent.click(screen.getByRole('link', { name: 'Get an API key' }))

    expect(put).toHaveBeenCalledWith('/api/user/onboarding', {
      images_next_step_shown: true,
    })
    expect(track).toHaveBeenCalledWith('images.next_step', { action: 'keys' })
    await waitFor(() =>
      expect(screen.queryByText('Your first image is ready')).toBeNull()
    )
  })

  it('closing the card saves the flag without reporting an action', async () => {
    const put = stubApi({ finished: 1 })
    renderStudio()

    await screen.findByText('Your first image is ready')
    await userEvent.click(screen.getByRole('button', { name: 'Close' }))

    expect(put).toHaveBeenCalledTimes(1)
    expect(track).not.toHaveBeenCalledWith('images.next_step', expect.anything())
    await waitFor(() =>
      expect(screen.queryByText('Your first image is ready')).toBeNull()
    )
  })

  it('is not offered to an account that already had pictures before the request', async () => {
    stubApi({ finished: 1, own: [2, 3] })
    renderStudio()

    await screen.findByRole('button', { name: 'Generate' })
    await waitFor(() =>
      expect(
        vi
          .mocked(api.get)
          .mock.calls.some((c) => c[0] === `/api/images/jobs/${JOB}`)
      ).toBe(true)
    )
    expect(screen.queryByText('Your first image is ready')).toBeNull()
  })

  it('does not show again once the flag is saved', async () => {
    stubApi({ finished: 1 })
    useAuthStore.setState((s) => ({
      auth: {
        ...s.auth,
        user: member({ images_next_step_shown: true }),
      },
    }))
    renderStudio()

    await screen.findByRole('button', { name: 'Generate' })
    await waitFor(() =>
      expect(
        vi
          .mocked(api.get)
          .mock.calls.some((c) => c[0] === `/api/images/jobs/${JOB}`)
      ).toBe(true)
    )
    expect(screen.queryByText('Your first image is ready')).toBeNull()
  })
})
