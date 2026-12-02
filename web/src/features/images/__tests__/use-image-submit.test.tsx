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
import { act, renderHook } from '@testing-library/react'
import { AxiosError } from 'axios'
import type { ReactNode } from 'react'
import { afterEach, describe, expect, it, vi } from 'vitest'

import { api } from '@/lib/api'

import { useImageSubmit } from '../hooks/use-image-submit'
import type { ImageParams } from '../types'

const JOB_ID = 'job_abcdefghij0123456789'
const params: ImageParams = {
  model: 'gpt-image-2',
  prompt: 'a red kite',
  size: '1024x1024',
  quality: 'high',
  count: 1,
  sourceRef: null,
}

const acceptedBody = {
  success: true,
  data: {
    public_id: JOB_ID,
    status: 'queued',
    n: 1,
    created_at: 1_780_000_000,
    result_refs: [],
  },
}

function httpError(status: number, code: string) {
  const error = new AxiosError('failed')
  error.response = {
    status,
    data: { success: false, code },
    statusText: '',
    headers: {},
    config: {} as never,
  }
  return error
}

function setup() {
  const client = new QueryClient({
    defaultOptions: { queries: { retry: false } },
  })
  const onAccepted = vi.fn()
  const view = renderHook(() => useImageSubmit({ onAccepted }), {
    wrapper: ({ children }: { children: ReactNode }) => (
      <QueryClientProvider client={client}>{children}</QueryClientProvider>
    ),
  })
  return { ...view, onAccepted }
}

const sentKeys = (post: { mock: { calls: unknown[][] } }) =>
  post.mock.calls.map(
    (call) => (call[1] as { idempotency_key: string }).idempotency_key
  )

afterEach(() => vi.restoreAllMocks())

describe('useImageSubmit idempotency', () => {
  it('retries a request whose outcome is unknown with the same key', async () => {
    const post = vi
      .spyOn(api, 'post')
      .mockRejectedValueOnce(new AxiosError('Network Error'))
      .mockResolvedValueOnce({ data: acceptedBody })
    const { result } = setup()

    await act(() => result.current.submit(params, 'default'))
    expect(result.current.failure).toBe('network')
    await act(() => result.current.submit(params, 'default'))

    const [first, second] = sentKeys(post)
    expect(first).toBeTruthy()
    expect(second).toBe(first)
  })

  it('uses a new key when the request changed after a failed attempt', async () => {
    const post = vi
      .spyOn(api, 'post')
      .mockRejectedValueOnce(new AxiosError('Network Error'))
      .mockResolvedValueOnce({ data: acceptedBody })
    const { result } = setup()

    await act(() => result.current.submit(params, 'default'))
    await act(() =>
      result.current.submit({ ...params, prompt: 'a blue kite' }, 'default')
    )

    const [first, second] = sentKeys(post)
    expect(second).not.toBe(first)
  })

  it('uses a new key for the next request once the job was accepted', async () => {
    const post = vi.spyOn(api, 'post').mockResolvedValue({ data: acceptedBody })
    const { result, onAccepted } = setup()

    await act(() => result.current.submit(params, 'default'))
    await act(() => result.current.submit(params, 'default'))

    const [first, second] = sentKeys(post)
    expect(second).not.toBe(first)
    expect(onAccepted).toHaveBeenCalledTimes(2)
  })

  it('starts fresh after a definite refusal from the server', async () => {
    const post = vi
      .spyOn(api, 'post')
      .mockRejectedValueOnce(httpError(403, 'IMAGE_QUOTA_INSUFFICIENT'))
      .mockResolvedValueOnce({ data: acceptedBody })
    const { result } = setup()

    await act(() => result.current.submit(params, 'default'))
    expect(result.current.failure).toBe('quota')
    await act(() => result.current.submit(params, 'default'))

    const [first, second] = sentKeys(post)
    expect(second).not.toBe(first)
    expect(result.current.failure).toBeNull()
  })

  it('ignores a second submit while the first is still in flight', async () => {
    let finish: (value: unknown) => void = () => {}
    const post = vi
      .spyOn(api, 'post')
      .mockImplementation(() => new Promise((resolve) => (finish = resolve)))
    const { result } = setup()

    let first: Promise<unknown> = Promise.resolve()
    act(() => {
      first = result.current.submit(params, 'default')
    })
    await act(() => result.current.submit(params, 'default'))
    expect(post).toHaveBeenCalledTimes(1)

    await act(async () => {
      finish({ data: acceptedBody })
      await first
    })
  })

  it('sends the prompt in the request body only, never in the URL', async () => {
    const post = vi.spyOn(api, 'post').mockResolvedValue({ data: acceptedBody })
    const { result } = setup()

    await act(() => result.current.submit(params, 'default'))

    const [url, body] = post.mock.calls[0] ?? []
    expect(url).toBe('/api/images/jobs')
    expect(String(url)).not.toContain('kite')
    expect(body).toMatchObject({ prompt: 'a red kite', group: 'default', n: 1 })
  })
})
