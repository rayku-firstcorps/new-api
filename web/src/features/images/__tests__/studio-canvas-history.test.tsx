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
import type { ReactNode } from 'react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

import { api } from '@/lib/api'
import { useAuthStore, type AuthUser } from '@/stores/auth-store'

import { ImagesStudioPage } from '../studio-page'
import {
  canvasId,
  imageId,
  installCanvasServer,
  newServer,
  type FakeServer,
} from './canvas-server'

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
const toast = vi.hoisted(() => ({
  error: vi.fn(),
  success: vi.fn(),
  plain: vi.fn(),
}))
vi.mock('sonner', () => ({
  toast: Object.assign((...args: unknown[]) => toast.plain(...args), toast),
}))

const ok = (data: unknown) => ({ data: { success: true, data } })

const wireImage = (n: number) => ({
  public_id: imageId(n),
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
})

/** The canvas endpoints of the fake server, plus everything else the studio page asks for. */
function stubStudio(
  server: FakeServer,
  activeJobs: Record<string, unknown>[] = []
) {
  installCanvasServer(server)
  const canvasGet = vi.mocked(api.get).getMockImplementation()
  vi.mocked(api.get).mockImplementation(async (url: string, config) => {
    if (url === '/api/images/config') {
      return ok({
        models: [
          {
            model: 'gpt-image-2',
            sizes: ['1024x1024'],
            qualities: ['low'],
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
    if (url === '/api/images/jobs') return ok({ items: activeJobs })
    if (url.startsWith('/api/images/jobs/')) return ok(activeJobs[0])
    if (url === '/api/images/links') return ok({ links: [] })
    if (url === '/api/subscription/self') return ok({ subscriptions: [] })
    if (url === '/api/images') {
      const refs = new Set(
        String((config?.params as { refs?: string } | undefined)?.refs ?? '')
          .split(',')
          .filter(Boolean)
      )
      const items = server.canvases
        .flatMap((c) => c.members)
        .filter((m) => refs.has(imageId(m)))
        .map(wireImage)
      return ok({ items })
    }
    if (url.startsWith('/api/images/img_')) {
      const n = server.canvases
        .flatMap((c) => c.members)
        .find((m) => url.endsWith(imageId(m)))
      if (n === undefined) throw new Error(`Unexpected GET ${url}`)
      return ok(wireImage(n))
    }
    if (!canvasGet) throw new Error(`Unexpected GET ${url}`)
    return canvasGet(url, config)
  })
}

const member: AuthUser = {
  id: 1,
  username: 'u',
  role: 1,
  quota: 1000,
  group: 'default',
}

function renderStudio(search: Record<string, string> = {}) {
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
  for (const fn of Object.values(toast)) fn.mockClear()
  useAuthStore.setState((s) => ({
    auth: { ...s.auth, user: null, bootstrapState: 'checking' },
  }))
})

describe('canvas bar', () => {
  it('shows the canvas name as the button that opens History, with History and New canvas beside it', async () => {
    stubStudio(newServer([{ n: 1, name: 'Spring set', members: [1] }]))
    const user = userEvent.setup()
    renderStudio()

    const name = await screen.findByRole('button', {
      name: 'Canvas: Spring set. Open history',
    })
    expect(screen.getByRole('button', { name: 'History' })).toBeInTheDocument()
    expect(screen.getByRole('button', { name: 'New canvas' })).toBeEnabled()
    expect(screen.queryByRole('button', { name: 'Clear canvas' })).toBeNull()

    await user.click(name)
    expect(
      await screen.findByRole('dialog', { name: 'Canvas history' })
    ).toBeInTheDocument()
  })

  it('keeps New canvas enabled on an empty canvas, without a "nothing to clear" hint', async () => {
    stubStudio(newServer([{ n: 1, name: null, members: [] }]))
    renderStudio()

    expect(
      await screen.findByRole('button', { name: 'New canvas' })
    ).toBeEnabled()
    expect(screen.queryByText('Nothing to clear')).toBeNull()
    // The bar is still there on the empty canvas, so History stays reachable.
    expect(screen.getByRole('button', { name: 'History' })).toBeEnabled()
  })

  it('disables New canvas and says why once the canvas limit is reached', async () => {
    const server = newServer([{ n: 1, name: 'Mine', members: [1] }])
    server.totalOverride = 200
    stubStudio(server)
    renderStudio()

    const button = await screen.findByRole('button', { name: 'New canvas' })
    await waitFor(() => expect(button).toBeDisabled())
    expect(button).toHaveAttribute(
      'title',
      'You have reached the limit of 200 canvases. Delete one to start a new one.'
    )
  })

  it('asks a visitor to sign in and shows no canvas controls or canvas request', async () => {
    stubStudio(newServer([{ n: 1, members: [1] }]))
    useAuthStore.setState((s) => ({ auth: { ...s.auth, user: null } }))
    renderStudio()

    expect(
      await screen.findByText('Sign in to use the canvas')
    ).toBeInTheDocument()
    expect(screen.queryByRole('button', { name: 'New canvas' })).toBeNull()
    expect(screen.queryByRole('button', { name: 'History' })).toBeNull()
    expect(api.get).not.toHaveBeenCalledWith(
      '/api/images/canvases/active',
      expect.anything()
    )
  })
})

describe('requests on other canvases', () => {
  const job = (canvas: number) => ({
    public_id: `job_${'a'.repeat(20)}`,
    status: 'running',
    kind: 'generate',
    prompt: 'a red kite',
    model: 'gpt-image-2',
    size: '1024x1024',
    quality: 'low',
    n: 1,
    canvas_id: canvasId(canvas),
    created_at: 1_780_000_000,
    result_refs: [],
  })

  it('counts a running request of another canvas, keeps it off this canvas and in the request list', async () => {
    stubStudio(newServer([{ n: 1, name: 'Mine', members: [1] }]), [job(2)])
    renderStudio()

    expect(
      await screen.findByText('Requests in progress on other canvases: 1')
    ).toBeInTheDocument()
    // The request is in the composer's list, but it is not drawn as a node here.
    expect(
      await screen.findByRole('region', { name: 'Requests' })
    ).toBeInTheDocument()
    expect(
      screen.queryByRole('button', { name: /Stop waiting for: a red kite/ })
    ).toBeNull()
  })

  it('does not count a running request of the canvas on screen', async () => {
    stubStudio(newServer([{ n: 1, name: 'Mine', members: [1] }]), [job(1)])
    renderStudio()

    await screen.findByRole('button', { name: /Stop waiting for: a red kite/ })
    expect(
      screen.queryByText(/Requests in progress on other canvases/)
    ).toBeNull()
  })
})

describe('New canvas on the page', () => {
  const nameField = () =>
    screen.findByRole('textbox', { name: 'Name this canvas' })
  const patches = (server: FakeServer) =>
    server.calls.filter((c) => c.method === 'PATCH')
  const posts = (server: FakeServer) =>
    server.calls.filter(
      (c) => c.method === 'POST' && c.url === '/api/images/canvases'
    )

  it('empties the canvas, keeps the prompt and the settings, drops the edit source and asks for a name', async () => {
    const server = newServer([{ n: 1, name: 'Spring set', members: [1, 2] }])
    stubStudio(server)
    const user = userEvent.setup()
    renderStudio({ edit: imageId(2) })

    expect(await screen.findByText('Editing this image')).toBeInTheDocument()
    const prompt = screen.getByRole('textbox', { name: 'Prompt' })
    await user.type(prompt, 'a red kite')

    await user.click(await screen.findByRole('button', { name: 'New canvas' }))

    expect(await screen.findByText('Your canvas is empty')).toBeInTheDocument()
    expect(posts(server)).toHaveLength(1)
    expect(screen.queryByText('Editing this image')).toBeNull()
    expect(screen.getByRole('textbox', { name: 'Prompt' })).toHaveValue(
      'a red kite'
    )
    expect(toast.plain).toHaveBeenCalledWith(
      'New canvas started. "Spring set" is in History.',
      expect.objectContaining({
        action: expect.objectContaining({ label: 'Undo' }),
      })
    )
    // The input, not the canvas viewport, has focus.
    const field = await nameField()
    await waitFor(() => expect(field).toHaveFocus())
    expect(field).toHaveValue('')
    expect(field).toHaveAttribute('placeholder', 'Untitled canvas')
    // The old canvas and its images are untouched.
    expect(server.canvases.find((c) => c.n === 1)?.members).toEqual([1, 2])
  })

  it('makes no request on an empty canvas and focuses the name field', async () => {
    const server = newServer([{ n: 1, name: null, members: [] }])
    stubStudio(server)
    const user = userEvent.setup()
    renderStudio()

    await user.click(await screen.findByRole('button', { name: 'New canvas' }))

    const field = await nameField()
    await waitFor(() => expect(field).toHaveFocus())
    expect(posts(server)).toHaveLength(0)
    expect(toast.plain).not.toHaveBeenCalled()
  })

  it('renames the canvas with its version on Enter and returns to the name button', async () => {
    const server = newServer([{ n: 1, name: null, members: [] }])
    stubStudio(server)
    const user = userEvent.setup()
    renderStudio()
    await user.click(await screen.findByRole('button', { name: 'New canvas' }))
    const field = await nameField()
    await waitFor(() => expect(field).toHaveFocus())

    await user.type(field, 'Beach{Enter}')

    expect(
      await screen.findByRole('button', { name: 'Canvas: Beach. Open history' })
    ).toBeInTheDocument()
    expect(
      screen.queryByRole('textbox', { name: 'Name this canvas' })
    ).toBeNull()
    expect(patches(server)).toHaveLength(1)
    expect(patches(server)[0].body).toEqual({ name: 'Beach', version: 1 })
  })

  it('keeps Untitled canvas and sends nothing on Escape', async () => {
    const server = newServer([{ n: 1, name: null, members: [] }])
    stubStudio(server)
    const user = userEvent.setup()
    renderStudio()
    await user.click(await screen.findByRole('button', { name: 'New canvas' }))
    const field = await nameField()
    await waitFor(() => expect(field).toHaveFocus())

    await user.type(field, 'Draft{Escape}')

    expect(
      await screen.findByRole('button', {
        name: 'Canvas: Untitled canvas. Open history',
      })
    ).toBeInTheDocument()
    expect(patches(server)).toHaveLength(0)
  })

  it('keeps Untitled canvas when the empty field loses focus', async () => {
    const server = newServer([{ n: 1, name: null, members: [] }])
    stubStudio(server)
    const user = userEvent.setup()
    renderStudio()
    await user.click(await screen.findByRole('button', { name: 'New canvas' }))
    const field = await nameField()
    await waitFor(() => expect(field).toHaveFocus())

    await user.tab()

    expect(
      await screen.findByRole('button', {
        name: 'Canvas: Untitled canvas. Open history',
      })
    ).toBeInTheDocument()
    expect(patches(server)).toHaveLength(0)
  })

  it('saves the typed name when the field loses focus', async () => {
    const server = newServer([{ n: 1, name: null, members: [] }])
    stubStudio(server)
    const user = userEvent.setup()
    renderStudio()
    await user.click(await screen.findByRole('button', { name: 'New canvas' }))
    const field = await nameField()
    await waitFor(() => expect(field).toHaveFocus())

    await user.type(field, 'Beach')
    await user.tab()

    expect(
      await screen.findByRole('button', { name: 'Canvas: Beach. Open history' })
    ).toBeInTheDocument()
    expect(patches(server)).toHaveLength(1)
  })

  it('shows an inline error and sends nothing for a name of 61 characters', async () => {
    const server = newServer([{ n: 1, name: null, members: [] }])
    stubStudio(server)
    const user = userEvent.setup()
    renderStudio()
    await user.click(await screen.findByRole('button', { name: 'New canvas' }))
    const field = await nameField()
    await waitFor(() => expect(field).toHaveFocus())

    await user.type(field, 'a'.repeat(61))
    await user.keyboard('{Enter}')

    expect(await screen.findByRole('alert')).toHaveTextContent(
      'Use at most 60 characters.'
    )
    expect(field).toHaveAttribute('aria-invalid', 'true')
    expect(patches(server)).toHaveLength(0)
  })

  it('shows an inline error and sends nothing for a bidirectional control character', async () => {
    const server = newServer([{ n: 1, name: null, members: [] }])
    stubStudio(server)
    const user = userEvent.setup()
    renderStudio()
    await user.click(await screen.findByRole('button', { name: 'New canvas' }))
    const field = await nameField()
    await waitFor(() => expect(field).toHaveFocus())

    await user.type(field, 'a\u202Eb')
    await user.keyboard('{Enter}')

    expect(await screen.findByRole('alert')).toHaveTextContent(
      'The name can not contain control characters.'
    )
    expect(patches(server)).toHaveLength(0)
  })

  it('shows the latest name when it was renamed elsewhere, and renames anyway on the next Enter', async () => {
    const server = newServer([{ n: 1, name: null, members: [] }])
    stubStudio(server)
    const user = userEvent.setup()
    renderStudio()
    await user.click(await screen.findByRole('button', { name: 'New canvas' }))
    const field = await nameField()
    await waitFor(() => expect(field).toHaveFocus())
    // Another tab renamed it meanwhile.
    server.canvases[0].name = 'Elsewhere'
    server.canvases[0].version = 5

    await user.type(field, 'Mine{Enter}')

    expect(await screen.findByRole('alert')).toHaveTextContent(
      'This canvas was renamed elsewhere'
    )
    expect(field).toHaveValue('Elsewhere')

    await user.type(field, '{Enter}')
    expect(patches(server)).toHaveLength(2)
    expect(patches(server)[1].body).toEqual({ name: 'Elsewhere', version: 5 })
  })

  it('rolls the name back and says so when the rename fails', async () => {
    const server = newServer([{ n: 1, name: null, members: [] }])
    stubStudio(server)
    const user = userEvent.setup()
    renderStudio()
    await user.click(await screen.findByRole('button', { name: 'New canvas' }))
    const field = await nameField()
    await waitFor(() => expect(field).toHaveFocus())
    server.failNext = {
      op: 'rename',
      status: 500,
      data: { code: 'IMAGE_INTERNAL' },
    }

    await user.type(field, 'Beach{Enter}')

    await waitFor(() =>
      expect(toast.error).toHaveBeenCalledWith(
        "Couldn't rename the canvas. Try again."
      )
    )
    expect(await screen.findByRole('alert')).toBeInTheDocument()
    expect(screen.queryByRole('button', { name: /Canvas: Beach/ })).toBeNull()
    expect(server.canvases[0].name).toBeNull()
  })

  it('ends with the name field focused when New canvas is pressed in History', async () => {
    const server = newServer([{ n: 1, name: 'Spring set', members: [1] }])
    stubStudio(server)
    const user = userEvent.setup()
    renderStudio()
    await screen.findByRole('button', { name: /^Open image: prompt 1/ })
    await user.click(screen.getByRole('button', { name: 'History' }))
    const sheet = await screen.findByRole('dialog', { name: 'Canvas history' })

    await user.click(within(sheet).getByRole('button', { name: 'New canvas' }))

    await waitFor(() =>
      expect(
        screen.queryByRole('dialog', { name: 'Canvas history' })
      ).toBeNull()
    )
    const field = await nameField()
    await waitFor(() => expect(field).toHaveFocus())
    expect(posts(server)).toHaveLength(1)
  })
})

describe('History on the page', () => {
  it('opens another canvas, closes the panel and moves focus to the canvas', async () => {
    const server = newServer([
      { n: 1, name: 'Current', members: [1] },
      { n: 2, name: 'Beach', members: [2] },
    ])
    stubStudio(server)
    const user = userEvent.setup()
    renderStudio()

    await screen.findByRole('button', { name: /^Open image: prompt 1/ })
    await user.click(screen.getByRole('button', { name: 'History' }))
    await user.click(
      await screen.findByRole('button', { name: /^Open canvas Beach/ })
    )

    expect(
      await screen.findByRole('button', { name: /^Open image: prompt 2/ })
    ).toBeInTheDocument()
    expect(screen.queryByRole('dialog', { name: 'Canvas history' })).toBeNull()
    expect(
      screen.getByRole('button', { name: 'Canvas: Beach. Open history' })
    ).toBeInTheDocument()
    await waitFor(() =>
      expect(screen.getByRole('region', { name: 'Image canvas' })).toHaveFocus()
    )
  })

  it('puts focus back on the button that opened History when it is closed with Escape', async () => {
    stubStudio(newServer([{ n: 1, name: 'Current', members: [1] }]))
    const user = userEvent.setup()
    renderStudio()

    const history = await screen.findByRole('button', { name: 'History' })
    await user.click(history)
    await screen.findByRole('dialog', { name: 'Canvas history' })
    await user.keyboard('{Escape}')

    await waitFor(() =>
      expect(
        screen.queryByRole('dialog', { name: 'Canvas history' })
      ).toBeNull()
    )
    await waitFor(() => expect(history).toHaveFocus())
  })

  it('keeps each canvas with its own members when switching back and forth', async () => {
    const server = newServer([
      { n: 1, name: 'First', members: [1] },
      { n: 2, name: 'Second', members: [2] },
    ])
    stubStudio(server)
    const user = userEvent.setup()
    renderStudio()

    await screen.findByRole('button', { name: /^Open image: prompt 1/ })
    await user.click(screen.getByRole('button', { name: 'History' }))
    await user.click(
      await screen.findByRole('button', { name: /^Open canvas Second/ })
    )
    await screen.findByRole('button', { name: /^Open image: prompt 2/ })
    expect(
      screen.queryByRole('button', { name: /^Open image: prompt 1/ })
    ).toBeNull()

    await user.click(screen.getByRole('button', { name: 'History' }))
    await user.click(
      await screen.findByRole('button', { name: /^Open canvas First/ })
    )
    expect(
      await screen.findByRole('button', { name: /^Open image: prompt 1/ })
    ).toBeInTheDocument()
  })
})
