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

import { ImagesStudioPage } from '../studio-page'

// The reward banner (needs a real router) has its own tests.
vi.mock('@/features/promotions/components/promotion-reward-banner', () => ({
  PromotionRewardBanner: () => null,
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
  }) => opts.select({ location: { href: '/images', searchStr: '' } }),
}))

vi.mock('@/components/layout', () => ({
  PublicLayout: (props: { children: ReactNode }) => <div>{props.children}</div>,
}))

vi.mock('@/features/errors/not-found-error', () => ({
  NotFoundError: () => <div data-testid='not-found' />,
}))

const JOB = 'job_abcdefghij0123456789'

const MODELS = [
  {
    model: 'gpt-image-2',
    sizes: ['1024x1024', '1536x1024'],
    qualities: ['low', 'high'],
    max_n: 2,
    supports_edit: true,
  },
  {
    model: 'basic-image',
    sizes: ['512x512'],
    qualities: ['auto'],
    max_n: 1,
    supports_edit: false,
  },
]

const wireJob = (patch: Record<string, unknown> = {}) => ({
  public_id: JOB,
  status: 'queued',
  kind: 'generate',
  prompt: 'a red kite',
  model: 'gpt-image-2',
  size: '1024x1024',
  quality: 'low',
  n: 1,
  created_at: 1_780_000_000,
  result_refs: [],
  ...patch,
})

type Stub = {
  models?: typeof MODELS
  maxPromptChars?: number
  /** The server's active jobs (restored after a reload). */
  active?: Record<string, unknown>[]
  /** What `GET /api/images/jobs/:id` answers. */
  job?: Record<string, unknown>
  /** `false` = no group is bound for Images (`generation_configured`). */
  configured?: boolean
  /** The bound group's price ratio from the config. */
  groupRatio?: number
  /** A flat per-image price served by `/api/pricing`. */
  price?: number
}

function stubApi(stub: Stub = {}) {
  vi.spyOn(api, 'get').mockImplementation(async (url: string) => {
    const ok = (data: unknown) => ({ data: { success: true, data } })
    if (url === '/api/images/config') {
      return ok({
        models: stub.models ?? MODELS,
        max_prompt_chars: stub.maxPromptChars ?? 1000,
        max_upload_bytes: 1024 * 1024,
        generation_configured: stub.configured,
        group_ratio: stub.groupRatio,
      })
    }
    if (url === '/api/pricing' && stub.price !== undefined) {
      return ok([
        { model_name: 'gpt-image-2', quota_type: 1, model_price: stub.price },
      ])
    }
    if (url === '/api/images/jobs') return ok({ items: stub.active ?? [] })
    if (url === `/api/images/jobs/${JOB}`) return ok(stub.job ?? wireJob())
    if (url === '/api/images') return ok({ items: [], next_cursor: null })
    if (url === '/api/subscription/self') return ok({ subscriptions: [] })
    if (url === '/api/user/self') return ok({ quota: 1000 })
    return ok(null)
  })
  return vi.spyOn(api, 'post').mockImplementation(async (url: string) => {
    if (url === '/api/images/jobs') {
      return { data: { success: true, data: wireJob() } }
    }
    return { data: { success: true, data: wireJob({ status: 'canceled' }) } }
  })
}

const member = (quota: number): AuthUser => ({
  id: 1,
  username: 'u',
  role: 1,
  quota,
  group: 'default',
})

function setAuth(
  u: AuthUser | null,
  bootstrap: 'checking' | 'complete' = 'complete'
) {
  useAuthStore.setState((s) => ({
    auth: { ...s.auth, user: u, bootstrapState: bootstrap },
  }))
}

function renderStudio() {
  const client = new QueryClient({
    defaultOptions: { queries: { retry: false } },
  })
  return render(
    <QueryClientProvider client={client}>
      <ImagesStudioPage />
    </QueryClientProvider>
  )
}

const composer = () => screen.findByRole('textbox', { name: 'Prompt' })

beforeEach(() => setAuth(member(1000)))
afterEach(() => {
  vi.restoreAllMocks()
  setAuth(null, 'checking')
})

describe('the group for Images', () => {
  it('offers no group choice, even to an account that may use several groups', async () => {
    stubApi()
    renderStudio()
    await composer()

    expect(screen.queryByLabelText('Group')).toBeNull()
    expect(screen.getByLabelText('Model')).toBeInTheDocument()
  })

  it('prices the estimate with the bound group ratio from the config', async () => {
    stubApi({ price: 0.04, groupRatio: 2 })
    const user = userEvent.setup()
    renderStudio()
    await user.type(await composer(), 'a red kite')

    expect(await screen.findByText('$0.08')).toBeInTheDocument()
  })

  it('blocks generating and tells a member it is not set up, without a settings link', async () => {
    const post = stubApi({ configured: false })
    renderStudio()

    expect(
      await screen.findByText("Image generation isn't set up yet.")
    ).toBeInTheDocument()
    expect(screen.getByRole('button', { name: 'Generate' })).toBeDisabled()
    expect(screen.queryByRole('link', { name: 'Set it up' })).toBeNull()
    expect(post).not.toHaveBeenCalled()
  })

  it('links an admin to the Image studio settings from the notice', async () => {
    stubApi({ configured: false })
    setAuth({ ...member(1000), role: 10 })
    renderStudio()

    expect(
      await screen.findByRole('link', { name: 'Set it up' })
    ).toHaveAttribute('href', '/system-settings/content/$section')
    expect(screen.getByRole('button', { name: 'Generate' })).toBeDisabled()
  })

  it('treats a server that does not send the flag as configured', async () => {
    stubApi()
    renderStudio()

    expect(
      await screen.findByRole('button', { name: 'Generate' })
    ).toBeEnabled()
    expect(screen.queryByText("Image generation isn't set up yet.")).toBeNull()
  })

  it('says it is not set up when the server refuses a job for lack of a bound group', async () => {
    const post = stubApi()
    const refusal = new AxiosError('Request failed with status code 422')
    refusal.response = {
      status: 422,
      data: { success: false, code: 'IMAGE_GROUP_NOT_CONFIGURED' },
      statusText: '',
      headers: {},
      config: {} as never,
    }
    post.mockRejectedValue(refusal)
    const user = userEvent.setup()
    renderStudio()

    await user.type(await composer(), 'a red kite')
    await user.type(
      screen.getByRole('textbox', { name: 'Prompt' }),
      '{Control>}{Enter}{/Control}'
    )

    expect(
      await screen.findByText("Image generation isn't set up yet.")
    ).toBeInTheDocument()
  })
})

describe('composer access states', () => {
  it('asks a signed-out visitor to sign in instead of offering a submit button', async () => {
    stubApi()
    setAuth(null)
    renderStudio()

    expect(
      await screen.findByRole('link', { name: 'Sign in to generate' })
    ).toHaveAttribute('href', '/sign-in')
    expect(screen.queryByRole('button', { name: 'Generate' })).toBeNull()
  })

  it('disables Generate and points to the wallet for an account without credits', async () => {
    stubApi()
    setAuth(member(0))
    renderStudio()

    expect(await screen.findByText('No credits left')).toBeInTheDocument()
    expect(
      await screen.findByRole('button', { name: 'Generate' })
    ).toBeDisabled()
    expect(screen.getByRole('link', { name: 'Add credits' })).toHaveAttribute(
      'href',
      '/wallet'
    )
  })

  it('shows an enabled Generate button when the account has credits', async () => {
    stubApi()
    renderStudio()

    expect(
      await screen.findByRole('button', { name: 'Generate' })
    ).toBeEnabled()
  })

  it('says there are no image models when the list is empty', async () => {
    stubApi({ models: [] })
    renderStudio()

    expect(
      await screen.findByText('No image models are available yet.')
    ).toBeInTheDocument()
    expect(screen.getByRole('button', { name: 'Generate' })).toBeDisabled()
  })
})

describe('submitting from the keyboard', () => {
  it('writes a prompt, picks a size and submits with Ctrl+Enter', async () => {
    const post = stubApi()
    const user = userEvent.setup()
    renderStudio()

    await user.type(await composer(), 'a red kite')
    await user.selectOptions(screen.getByLabelText('Size'), '1536x1024')
    await user.type(
      screen.getByRole('textbox', { name: 'Prompt' }),
      '{Control>}{Enter}{/Control}'
    )

    await waitFor(() => expect(post).toHaveBeenCalledTimes(1))
    const [url, body] = post.mock.calls[0] ?? []
    expect(url).toBe('/api/images/jobs')
    expect(body).toMatchObject({
      prompt: 'a red kite',
      model: 'gpt-image-2',
      size: '1536x1024',
      quality: 'low',
      n: 1,
    })
    expect(body).not.toHaveProperty('group')
    expect(await screen.findByText('Waiting in the queue')).toBeInTheDocument()
  })

  it('says in the composer that the model has no price when the server refuses to start', async () => {
    const post = stubApi()
    const refusal = new AxiosError('Request failed with status code 422')
    refusal.response = {
      status: 422,
      data: { success: false, code: 'IMAGE_MODEL_UNPRICED' },
      statusText: '',
      headers: {},
      config: {} as never,
    }
    post.mockRejectedValue(refusal)
    const user = userEvent.setup()
    renderStudio()

    await user.type(await composer(), 'a red kite')
    await user.type(
      screen.getByRole('textbox', { name: 'Prompt' }),
      '{Control>}{Enter}{/Control}'
    )

    expect(
      await screen.findByText(/This model has no price set yet/)
    ).toBeInTheDocument()
    expect(screen.queryByText(/Couldn't start the request/)).toBeNull()
  })

  it('does not submit an empty prompt and explains why', async () => {
    const post = stubApi()
    const user = userEvent.setup()
    renderStudio()

    await user.click(await screen.findByRole('button', { name: 'Generate' }))

    expect(post).not.toHaveBeenCalled()
    expect(
      await screen.findByText('Describe the image you want.')
    ).toBeInTheDocument()
    expect(screen.getByRole('textbox', { name: 'Prompt' })).toHaveFocus()
  })

  it('shows the character count from 80% of the limit', async () => {
    stubApi({ maxPromptChars: 10 })
    const user = userEvent.setup()
    renderStudio()

    await user.type(await composer(), 'abcdefgh')

    expect(screen.getByText('8 / 10')).toBeInTheDocument()
  })

  it('resets the size to what the new model offers and says so', async () => {
    stubApi()
    const user = userEvent.setup()
    renderStudio()
    await composer()

    await user.selectOptions(screen.getByLabelText('Model'), 'basic-image')

    expect(screen.getByLabelText('Size')).toHaveValue('512x512')
    expect(screen.getByText(/Reset for this model/)).toBeInTheDocument()
  })
})

describe('source image upload', () => {
  it('refuses a file whose bytes are not PNG, JPEG or WebP and sends nothing', async () => {
    const post = stubApi()
    const user = userEvent.setup()
    const view = renderStudio()
    await composer()

    const input = view.container.querySelector('input[type="file"]')
    expect(input).not.toBeNull()
    const fake = new File(
      ['<svg xmlns="http://www.w3.org/2000/svg"/>'],
      'photo.png',
      {
        type: 'image/png',
      }
    )
    await user.upload(input as HTMLInputElement, fake)

    expect(
      await screen.findByText('Use a PNG, JPEG or WebP image.')
    ).toBeInTheDocument()
    expect(post).not.toHaveBeenCalled()
  })

  it('is not offered for a model that cannot edit', async () => {
    stubApi()
    const user = userEvent.setup()
    renderStudio()
    await composer()
    expect(
      screen.getByText('Add a source image to edit (optional)')
    ).toBeInTheDocument()

    await user.selectOptions(screen.getByLabelText('Model'), 'basic-image')

    expect(
      screen.queryByText('Add a source image to edit (optional)')
    ).toBeNull()
  })
})

describe('requests in progress', () => {
  it('can really cancel a queued request', async () => {
    const post = stubApi({ active: [wireJob()], job: wireJob() })
    const user = userEvent.setup()
    renderStudio()

    await user.click(await screen.findByRole('button', { name: 'Cancel' }))

    await waitFor(() =>
      expect(post).toHaveBeenCalledWith(
        `/api/images/jobs/${JOB}/cancel`,
        {},
        expect.anything()
      )
    )
  })

  it('only offers to stop waiting for a running request and explains that it still bills', async () => {
    const post = stubApi({
      active: [wireJob({ status: 'running' })],
      job: wireJob({ status: 'running' }),
    })
    const user = userEvent.setup()
    renderStudio()

    const stop = await screen.findByRole('button', { name: 'Stop waiting' })
    expect(screen.queryByRole('button', { name: 'Cancel' })).toBeNull()
    expect(
      screen.getByText(/still saved to My images and billed/)
    ).toBeInTheDocument()

    await user.click(stop)

    expect(screen.queryByRole('button', { name: 'Stop waiting' })).toBeNull()
    expect(post).not.toHaveBeenCalled()
  })

  it('shows why a request failed and puts it back into the composer to edit', async () => {
    stubApi({
      active: [wireJob({ status: 'running' })],
      job: wireJob({
        status: 'failed',
        failure_reason: 'content_policy',
        prompt: 'blocked prompt',
      }),
    })
    const user = userEvent.setup()
    renderStudio()

    expect(
      await screen.findByText(/blocked by the content policy/)
    ).toBeInTheDocument()
    await user.click(screen.getByRole('button', { name: 'Edit prompt' }))

    await waitFor(() =>
      expect(screen.getByRole('textbox', { name: 'Prompt' })).toHaveValue(
        'blocked prompt'
      )
    )
    expect(screen.queryByText(/blocked by the content policy/)).toBeNull()
  })

  it('never claims an interrupted request was not charged and links to the usage log', async () => {
    stubApi({
      active: [wireJob({ status: 'running' })],
      job: wireJob({ status: 'failed', failure_reason: 'interrupted' }),
    })
    renderStudio()

    expect(await screen.findByText(/may have been charged/)).toBeInTheDocument()
    expect(
      screen.getByRole('link', { name: 'Check usage log' })
    ).toHaveAttribute('href', '/usage-logs')
    expect(screen.queryByRole('button', { name: 'Try again' })).toBeNull()
  })

  it('says an unpriced model is not available, that nothing was charged, and offers no retry', async () => {
    stubApi({
      active: [wireJob({ status: 'running' })],
      job: wireJob({ status: 'failed', failure_reason: 'model_unavailable' }),
    })
    renderStudio()

    expect(
      await screen.findByText(/This model is not available right now/)
    ).toBeInTheDocument()
    expect(screen.queryByRole('button', { name: 'Try again' })).toBeNull()
    expect(screen.queryByText(/returned an error/)).toBeNull()
  })

  it('offers the wallet when the request failed for lack of credits', async () => {
    stubApi({
      active: [wireJob({ status: 'running' })],
      job: wireJob({ status: 'failed', failure_reason: 'quota_insufficient' }),
    })
    renderStudio()

    const card = (
      await screen.findByText(/Not enough credits to finish/)
    ).closest('li')
    expect(card).not.toBeNull()
    expect(
      within(card as HTMLElement).getByRole('link', { name: 'Add credits' })
    ).toHaveAttribute('href', '/wallet')
  })
})

describe('Use the API block', () => {
  it('is collapsed by default and never contains the typed prompt', async () => {
    stubApi()
    const user = userEvent.setup()
    renderStudio()

    await user.type(await composer(), 'my private idea')
    expect(screen.queryByText(/generate\.sh/)).toBeNull()

    await user.click(screen.getByRole('button', { name: 'Use the API' }))

    const code = await screen.findByText(/images\/generations/)
    expect(code.textContent).toContain('YOUR_API_KEY')
    expect(code.textContent).toContain('gpt-image-2')
    expect(code.textContent).not.toContain('my private idea')
  })
})
