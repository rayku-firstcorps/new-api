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
import type { ReactNode } from 'react'
import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest'

import { api } from '@/lib/api'
import { useAuthStore } from '@/stores/auth-store'

import type { UsageLog } from '../../data/schema'
import { DetailsDialog } from '../dialogs/details-dialog'

vi.mock('@tanstack/react-router', async (importOriginal) => ({
  ...(await importOriginal<typeof import('@tanstack/react-router')>()),
  Link: (props: {
    to: string
    search?: Record<string, string>
    children?: ReactNode
  }) => (
    <a href={`${props.to}?${new URLSearchParams(props.search).toString()}`}>
      {props.children}
    </a>
  ),
}))

const IMAGE_ID = 'img_abcdefghij0123456789'
const VIEWER = 7

const wireImage = {
  public_id: IMAGE_ID,
  kind: 'generate',
  prompt: 'a red kite',
  model: 'gpt-image-2',
  size: '1024x1024',
  quality: 'high',
  width: 1024,
  height: 1024,
  format: 'png',
  favorite: false,
  source_refs: [],
  created_at: 1_780_000_000,
}

function makeLog(patch: Partial<UsageLog> = {}, path?: string): UsageLog {
  return {
    id: 1,
    user_id: VIEWER,
    created_at: 1,
    type: 2,
    content: '',
    username: 'user',
    token_name: 'image-studio-default',
    model_name: 'gpt-image-2',
    quota: 100,
    prompt_tokens: 0,
    completion_tokens: 0,
    use_time: 1,
    is_stream: false,
    channel: 1,
    channel_name: 'channel',
    token_id: 0,
    group: 'default',
    ip: '',
    other: JSON.stringify({ request_path: path ?? '/v1/images/generations' }),
    request_id: 'req-1',
    upstream_request_id: '',
    ...patch,
  }
}

type Lookup = 'found' | 'none' | 'error'

function stubLookup(result: Lookup) {
  return vi.spyOn(api, 'get').mockImplementation(async (url: string) => {
    if (url !== '/api/images') throw new Error(`unexpected GET ${url}`)
    if (result === 'error') throw new Error('forbidden')
    const items = result === 'found' ? [wireImage] : []
    return { data: { success: true, data: { items } } }
  })
}

const imageCalls = (get: ReturnType<typeof stubLookup>) =>
  get.mock.calls.filter(([url]) => url === '/api/images')

function renderDetails(args: {
  log: UsageLog
  isAdmin?: boolean
  open?: boolean
}) {
  const client = new QueryClient({
    defaultOptions: { queries: { retry: false } },
  })
  client.setQueryData(['status'], {}, { updatedAt: Date.now() + 60_000 })
  return render(
    <QueryClientProvider client={client}>
      <DetailsDialog
        log={args.log}
        isAdmin={args.isAdmin ?? false}
        isRoot={false}
        open={args.open ?? true}
        onOpenChange={() => undefined}
      />
    </QueryClientProvider>
  )
}

beforeEach(() =>
  useAuthStore.setState((s) => ({
    auth: {
      ...s.auth,
      user: { id: VIEWER, username: 'u', role: 1, quota: 1 },
      bootstrapState: 'complete',
    },
  }))
)
afterEach(() => {
  vi.restoreAllMocks()
  useAuthStore.setState((s) => ({
    auth: { ...s.auth, user: null, bootstrapState: 'checking' },
  }))
})

describe('usage log "View image" link', () => {
  test("links the viewer's own image request to the image in the gallery", async () => {
    const get = stubLookup('found')
    renderDetails({ log: makeLog() })

    const link = await screen.findByRole('link', { name: /View image/ })
    expect(link).toHaveAttribute(
      'href',
      `/images/gallery?tab=mine&image=${IMAGE_ID}`
    )
    expect(imageCalls(get)).toHaveLength(1)
    expect(imageCalls(get)[0][1]).toMatchObject({
      params: { request_id: 'req-1', limit: 1 },
    })
  })

  test('also works for an image edit request', async () => {
    stubLookup('found')
    renderDetails({ log: makeLog({}, '/v1/images/edits') })
    expect(
      await screen.findByRole('link', { name: /View image/ })
    ).toBeInTheDocument()
  })

  test('asks nothing while the details are closed', () => {
    const get = stubLookup('found')
    renderDetails({ log: makeLog(), open: false })
    expect(imageCalls(get)).toHaveLength(0)
  })

  test("shows no link and asks nothing when an administrator opens another user's log", async () => {
    const get = stubLookup('found')
    renderDetails({ log: makeLog({ user_id: 99 }), isAdmin: true })

    await screen.findByText('req-1')
    expect(imageCalls(get)).toHaveLength(0)
    expect(screen.queryByRole('link', { name: /View image/ })).toBeNull()
  })

  test('shows the link when an administrator opens their own log', async () => {
    stubLookup('found')
    renderDetails({ log: makeLog(), isAdmin: true })
    expect(
      await screen.findByRole('link', { name: /View image/ })
    ).toBeInTheDocument()
  })

  test('asks nothing for a request that is not an image generation or edit', async () => {
    const get = stubLookup('found')
    renderDetails({ log: makeLog({}, '/v1/chat/completions') })

    await screen.findByText('req-1')
    expect(imageCalls(get)).toHaveLength(0)
    expect(screen.queryByRole('link', { name: /View image/ })).toBeNull()
  })

  test('asks nothing for a log that is not a consumption log', async () => {
    const get = stubLookup('found')
    renderDetails({ log: makeLog({ type: 5 }) })

    await screen.findByText('req-1')
    expect(imageCalls(get)).toHaveLength(0)
  })

  test('shows no link when the image is gone from the gallery', async () => {
    const get = stubLookup('none')
    renderDetails({ log: makeLog() })

    await waitFor(() => expect(imageCalls(get)).toHaveLength(1))
    expect(screen.queryByRole('link', { name: /View image/ })).toBeNull()
  })

  test('shows no link and no error when the lookup fails', async () => {
    const get = stubLookup('error')
    renderDetails({ log: makeLog() })

    await waitFor(() => expect(imageCalls(get)).toHaveLength(1))
    expect(screen.queryByRole('link', { name: /View image/ })).toBeNull()
    expect(screen.queryByRole('alert')).toBeNull()
  })
})
