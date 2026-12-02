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
import { act, renderHook, waitFor } from '@testing-library/react'
import { AxiosError } from 'axios'
import type { ReactNode } from 'react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

import { api } from '@/lib/api'
import { useAuthStore } from '@/stores/auth-store'

import { imageKeys } from '../hooks/query-keys'
import { useImageSubmit } from '../hooks/use-image-submit'
import { useJobTracker } from '../hooks/use-job-tracker'
import type { ImageParams } from '../types'

const trackFeature = vi.hoisted(() => vi.fn())
vi.mock('@/lib/analytics', async (importOriginal) => ({
  ...(await importOriginal<typeof import('@/lib/analytics')>()),
  trackFeature,
}))

const JOB = 'job_aaaaaaaaaaaaaaaaaaaa'
const params: ImageParams = {
  model: 'gpt-image-2',
  prompt: 'a secret red kite',
  size: '1024x1024',
  quality: 'high',
  count: 1,
  sourceRef: null,
}

const wireJob = (status: string, extra: Record<string, unknown> = {}) => ({
  public_id: JOB,
  status,
  kind: 'generate',
  n: 1,
  created_at: 1_780_000_000,
  result_refs: status === 'succeeded' ? ['img_abcdefghij0123456789'] : [],
  ...extra,
})

function newClient() {
  return new QueryClient({ defaultOptions: { queries: { retry: false } } })
}
const wrapperFor =
  (client: QueryClient) =>
  ({ children }: { children: ReactNode }) => (
    <QueryClientProvider client={client}>{children}</QueryClientProvider>
  )

beforeEach(() => {
  trackFeature.mockClear()
  useAuthStore.setState((s) => ({
    auth: {
      ...s.auth,
      user: { id: 1, username: 'u', role: 1, quota: 0 },
      bootstrapState: 'complete',
    },
  }))
})
afterEach(() => {
  vi.restoreAllMocks()
  useAuthStore.setState((s) => ({
    auth: { ...s.auth, user: null, bootstrapState: 'checking' },
  }))
})

describe('submit events', () => {
  it('reports an accepted request once, with the image count only', async () => {
    vi.spyOn(api, 'post').mockResolvedValue({
      data: { success: true, data: wireJob('queued') },
    })
    const { result } = renderHook(
      () => useImageSubmit({ onAccepted: vi.fn() }),
      { wrapper: wrapperFor(newClient()) }
    )

    await act(async () => {
      await result.current.submit(params, 'default', null)
    })

    expect(trackFeature).toHaveBeenCalledTimes(1)
    expect(trackFeature).toHaveBeenCalledWith('images.generate_submitted', {
      count: 1,
    })
    expect(JSON.stringify(trackFeature.mock.calls)).not.toContain('kite')
  })

  it('reports an edit request as an edit', async () => {
    vi.spyOn(api, 'post').mockResolvedValue({
      data: { success: true, data: wireJob('queued', { kind: 'edit' }) },
    })
    const { result } = renderHook(
      () => useImageSubmit({ onAccepted: vi.fn() }),
      { wrapper: wrapperFor(newClient()) }
    )

    await act(async () => {
      await result.current.submit(
        { ...params, sourceRef: 'img_bbbbbbbbbbbbbbbbbbbb' },
        'default',
        null
      )
    })

    expect(trackFeature).toHaveBeenCalledWith('images.edit_submitted', {
      count: 1,
    })
  })

  it('reports nothing when the server rejects the request', async () => {
    const error = new AxiosError('failed')
    error.response = {
      status: 403,
      data: { success: false, code: 'IMAGE_QUOTA_INSUFFICIENT' },
      statusText: '',
      headers: {},
      config: {} as never,
    }
    vi.spyOn(api, 'post').mockRejectedValue(error)
    const { result } = renderHook(
      () => useImageSubmit({ onAccepted: vi.fn() }),
      { wrapper: wrapperFor(newClient()) }
    )

    await act(async () => {
      await result.current.submit(params, 'default', null)
    })

    expect(trackFeature).not.toHaveBeenCalled()
  })
})

describe('outcome events', () => {
  function stub(table: { status: string; active: boolean }) {
    return vi.spyOn(api, 'get').mockImplementation(async (url: string) => {
      if (url === '/api/images/jobs') {
        return {
          data: {
            success: true,
            data: { items: table.active ? [wireJob(table.status)] : [] },
          },
        }
      }
      if (url === '/api/user/self') {
        return { data: { success: true, data: { quota: 10 } } }
      }
      return {
        data: {
          success: true,
          data: wireJob(
            table.status,
            table.status === 'failed' ? { failure_reason: 'timeout' } : {}
          ),
        },
      }
    })
  }

  it('reports the result of a request this page submitted, once', async () => {
    const table = { status: 'running', active: false }
    stub(table)
    const client = newClient()
    const { result } = renderHook(() => useJobTracker({ signedIn: true }), {
      wrapper: wrapperFor(client),
    })

    act(() => result.current.track(JOB))
    await waitFor(() =>
      expect(result.current.jobs[0]?.job?.status).toBe('running')
    )
    expect(trackFeature).not.toHaveBeenCalled()

    table.status = 'succeeded'
    await act(() => client.invalidateQueries({ queryKey: imageKeys.job(JOB) }))
    await waitFor(() => expect(trackFeature).toHaveBeenCalledTimes(1))
    expect(trackFeature).toHaveBeenCalledWith('images.generate_succeeded', {
      edit: false,
      count: 1,
    })

    await act(() => client.invalidateQueries({ queryKey: imageKeys.job(JOB) }))
    expect(trackFeature).toHaveBeenCalledTimes(1)
  })

  it('reports a failed request with its failure reason', async () => {
    const table = { status: 'running', active: false }
    stub(table)
    const client = newClient()
    const { result } = renderHook(() => useJobTracker({ signedIn: true }), {
      wrapper: wrapperFor(client),
    })
    act(() => result.current.track(JOB))
    await waitFor(() =>
      expect(result.current.jobs[0]?.job?.status).toBe('running')
    )

    table.status = 'failed'
    await act(() => client.invalidateQueries({ queryKey: imageKeys.job(JOB) }))

    await waitFor(() =>
      expect(trackFeature).toHaveBeenCalledWith('images.generate_failed', {
        edit: false,
        failure_reason: 'timeout',
      })
    )
  })

  it('does not report a request that was only restored after a reload', async () => {
    const table = { status: 'running', active: true }
    stub(table)
    const client = newClient()
    const { result } = renderHook(() => useJobTracker({ signedIn: true }), {
      wrapper: wrapperFor(client),
    })
    await waitFor(() =>
      expect(result.current.jobs[0]?.job?.status).toBe('running')
    )

    table.status = 'succeeded'
    await act(() => client.invalidateQueries({ queryKey: imageKeys.job(JOB) }))
    await waitFor(() =>
      expect(result.current.jobs[0]?.job?.status).toBe('succeeded')
    )

    expect(trackFeature).not.toHaveBeenCalled()
  })
})
