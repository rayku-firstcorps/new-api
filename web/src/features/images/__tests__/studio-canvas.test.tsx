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
// The reward banner (needs a real router) has its own tests.
vi.mock('@/features/promotions/components/promotion-reward-banner', () => ({
  PromotionRewardBanner: () => null,
}))

vi.mock('@tanstack/react-router', () => ({
  Link: (props: { to: string; children?: ReactNode }) => (
    <a href={props.to}>{props.children}</a>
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

const wireImage = (n: number, patch: Record<string, unknown> = {}) => ({
  public_id: id(n),
  kind: 'generate',
  prompt: `prompt ${n}`,
  model: 'gpt-image-2',
  size: '1536x1024',
  quality: 'high',
  width: 1024,
  height: 1024,
  format: 'png',
  favorite: false,
  source_refs: [],
  created_at: 1_780_000_000 + n,
  ...patch,
})

const wireCanvas = (members: number[]) => ({
  canvas: {
    id: CANVAS,
    name: null,
    item_count: members.length,
    cover_image_ref: members.length > 0 ? id(members.at(-1) as number) : null,
    created_at: 1_780_000_000,
    updated_at: 1_780_000_000,
    last_opened_at: 1_780_000_000,
    version: 1,
    items: members.map((n) => ({
      image_ref: id(n),
      x: null,
      y: null,
      added_at: 1_780_000_000 + n,
    })),
  },
})

type Stub = {
  members?: number[]
  /** Images that exist besides the members (for `?edit=` / `?use=`). */
  library?: number[]
  links?: [number, number][]
  activeJobs?: Record<string, unknown>[]
}

function stubApi(stub: Stub = {}) {
  const members = stub.members ?? []
  const everything = [...members, ...(stub.library ?? [])]
  const ok = (data: unknown) => ({ data: { success: true, data } })
  vi.spyOn(api, 'get').mockImplementation(async (url: string) => {
    if (url === '/api/images/config') {
      return ok({
        models: [
          {
            model: 'gpt-image-2',
            sizes: ['1024x1024', '1536x1024'],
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
    if (url === '/api/images/canvases/active') return ok(wireCanvas(members))
    if (url === '/api/images/jobs') return ok({ items: stub.activeJobs ?? [] })
    if (url.startsWith('/api/images/jobs/')) {
      return ok({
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
      })
    }
    if (url === '/api/images/links') {
      return ok({
        links: (stub.links ?? []).map(([from, to]) => ({
          from_ref: id(from),
          to_ref: id(to),
        })),
      })
    }
    if (url === '/api/images') {
      return ok({ items: members.map((n) => wireImage(n)) })
    }
    if (url.startsWith('/api/images/img_')) {
      const n = everything.find((m) => url.endsWith(id(m)))
      if (n === undefined) throw new Error(`Unexpected GET ${url}`)
      return ok(wireImage(n, { prompt: 'a kite over the sea' }))
    }
    if (url === '/api/subscription/self') return ok({ subscriptions: [] })
    return ok(null)
  })
  const post = vi.spyOn(api, 'post').mockImplementation(async (url: string) => {
    if (url === '/api/images/jobs') {
      return ok({
        public_id: JOB,
        status: 'queued',
        kind: 'generate',
        prompt: 'a red kite',
        model: 'gpt-image-2',
        size: '1024x1024',
        quality: 'low',
        n: 1,
        canvas_id: CANVAS,
        created_at: 1_780_000_000,
        result_refs: [],
      })
    }
    return ok({ items: [] })
  })
  return { post }
}

const member: AuthUser = {
  id: 1,
  username: 'u',
  role: 1,
  quota: 1000,
  group: 'default',
}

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

beforeEach(() =>
  useAuthStore.setState((s) => ({
    auth: { ...s.auth, user: member, bootstrapState: 'complete' },
  }))
)
afterEach(() => {
  vi.restoreAllMocks()
  navigate.mockClear()
  useAuthStore.setState((s) => ({
    auth: { ...s.auth, user: null, bootstrapState: 'checking' },
  }))
})

describe('studio canvas', () => {
  it('draws the active canvas: the chain of an image and its edit, ending in a final output', async () => {
    stubApi({ members: [1, 2], links: [[1, 2]] })
    renderStudio()

    const final = await screen.findByRole('button', {
      name: /^Open image: prompt 2.*final output/,
    })
    expect(final).toBeInTheDocument()
    expect(
      screen.getByRole('button', { name: /^Open image: prompt 1/ })
    ).not.toHaveAccessibleName(/final output/)
    expect(screen.getAllByText('Final')).toHaveLength(1)
  })

  it('sends the open canvas with the request so the result lands on it', async () => {
    const { post } = stubApi({ members: [1] })
    const user = userEvent.setup()
    renderStudio()

    await screen.findByRole('button', { name: /^Open image: prompt 1/ })
    await user.type(
      await screen.findByRole('textbox', { name: 'Prompt' }),
      'a red kite'
    )
    await user.click(await screen.findByRole('button', { name: 'Generate' }))

    await waitFor(() =>
      expect(post).toHaveBeenCalledWith(
        '/api/images/jobs',
        expect.objectContaining({ canvas_id: CANVAS }),
        expect.anything()
      )
    )
  })

  it('shows a running request of this canvas as a node that can be stopped', async () => {
    stubApi({
      members: [1],
      activeJobs: [
        {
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
        },
      ],
    })
    renderStudio()

    expect(
      await screen.findByRole('button', {
        name: 'Stop waiting for: a red kite',
      })
    ).toBeInTheDocument()
  })

  it('asks a visitor to sign in on the canvas and makes no canvas request', async () => {
    stubApi()
    useAuthStore.setState((s) => ({ auth: { ...s.auth, user: null } }))
    renderStudio()

    expect(
      await screen.findByText('Sign in to use the canvas')
    ).toBeInTheDocument()
    expect(api.get).not.toHaveBeenCalledWith(
      '/api/images/canvases/active',
      expect.anything()
    )
  })

  it('shows an error state with a retry when the canvas cannot be loaded', async () => {
    stubApi()
    vi.spyOn(api, 'get').mockImplementation(async (url: string) => {
      if (url === '/api/images/canvases/active') throw new Error('network')
      return { data: { success: true, data: null } }
    })
    renderStudio()

    expect(
      await screen.findByText("Couldn't load your canvas.")
    ).toBeInTheDocument()
  })
})

describe('studio arrival intents', () => {
  it('?edit= makes the image the edit source, puts it on the canvas and focuses the prompt', async () => {
    const { post } = stubApi({ members: [1], library: [9] })
    renderStudio({ edit: id(9) })

    expect(await screen.findByText('Editing this image')).toBeInTheDocument()
    await waitFor(() =>
      expect(post).toHaveBeenCalledWith(
        `/api/images/canvases/${CANVAS}/items`,
        { image_refs: [id(9)] },
        expect.anything()
      )
    )
    await waitFor(() =>
      expect(screen.getByRole('textbox', { name: 'Prompt' })).toHaveFocus()
    )
  })

  it('?use= fills the prompt from the image without touching the canvas or the URL', async () => {
    const { post } = stubApi({ members: [1], library: [9] })
    renderStudio({ use: id(9) })

    const prompt = await screen.findByRole('textbox', { name: 'Prompt' })
    await waitFor(() => expect(prompt).toHaveValue('a kite over the sea'))
    expect(post).not.toHaveBeenCalledWith(
      expect.stringContaining('/items'),
      expect.anything(),
      expect.anything()
    )
    // The prompt is never written to the address bar.
    for (const call of navigate.mock.calls) {
      expect(JSON.stringify(call)).not.toContain('kite')
    }
  })

  it('asks before a prompt from ?use= replaces the draft the user typed', async () => {
    stubApi({ library: [9] })
    const user = userEvent.setup()
    const { rerender } = renderStudio()
    const prompt = await screen.findByRole('textbox', { name: 'Prompt' })
    await user.type(prompt, 'my own draft')

    const client = new QueryClient()
    rerender(
      <QueryClientProvider client={client}>
        <ImagesStudioPage search={{ use: id(9) }} />
      </QueryClientProvider>
    )
    expect(await screen.findByText('Replace your prompt?')).toBeInTheDocument()
    // The dialog makes the page inert, but the draft is still what the user typed.
    expect(
      screen.getByRole('textbox', { name: 'Prompt', hidden: true })
    ).toHaveValue('my own draft')

    await user.click(screen.getByRole('button', { name: 'Replace' }))
    await waitFor(() =>
      expect(screen.getByRole('textbox', { name: 'Prompt' })).toHaveValue(
        'a kite over the sea'
      )
    )
  })

  it('does not look anything up for a value that is not an image reference', async () => {
    stubApi()
    renderStudio({ edit: 'x" onerror="alert(1)' as never })

    await screen.findByRole('textbox', { name: 'Prompt' })
    expect(api.get).not.toHaveBeenCalledWith(
      expect.stringContaining('alert'),
      expect.anything()
    )
    expect(screen.queryByText('Editing this image')).toBeNull()
  })
})
