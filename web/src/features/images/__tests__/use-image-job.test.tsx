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
import type { ReactNode } from 'react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

import { api } from '@/lib/api'

import { useImageJob } from '../hooks/use-image-jobs'

const JOB = 'job_abcdefghij0123456789'
const wireJob = (status: string) => ({
  success: true,
  data: { id: JOB, status, n: 1, created_at: 1_780_000_000, result_refs: [] },
})

function wrapper() {
  const client = new QueryClient({
    defaultOptions: { queries: { retry: false } },
  })
  return {
    client,
    Wrapper: ({ children }: { children: ReactNode }) => (
      <QueryClientProvider client={client}>{children}</QueryClientProvider>
    ),
  }
}

beforeEach(() =>
  vi.useFakeTimers({
    toFake: ['setTimeout', 'clearTimeout', 'setInterval', 'clearInterval'],
  })
)
afterEach(() => {
  vi.useRealTimers()
  vi.restoreAllMocks()
})

/** Moves the fake clock and lets React and the query cache settle. */
const tick = (ms: number) =>
  act(async () => {
    await vi.advanceTimersByTimeAsync(ms)
  })

describe('useImageJob', () => {
  it('polls at least every 5 seconds until the job is terminal, then stops and refreshes the library', async () => {
    const statuses = ['queued', 'running', 'succeeded']
    const get = vi.spyOn(api, 'get').mockImplementation(async () => ({
      data: wireJob(
        statuses[Math.min(get.mock.calls.length - 1, statuses.length - 1)]
      ),
    }))
    const { client, Wrapper } = wrapper()
    const invalidate = vi.spyOn(client, 'invalidateQueries')
    const { result } = renderHook(() => useImageJob(JOB), { wrapper: Wrapper })

    await tick(0)
    expect(result.current.data?.status).toBe('queued')
    expect(get).toHaveBeenCalledTimes(1)

    await tick(5000)
    expect(result.current.data?.status).toBe('running')
    expect(get).toHaveBeenCalledTimes(2)

    await tick(5000)
    expect(result.current.data?.status).toBe('succeeded')
    expect(get).toHaveBeenCalledTimes(3)
    expect(invalidate).toHaveBeenCalledWith({ queryKey: ['images', 'library'] })

    // Terminal: no more requests however long we wait.
    await tick(60_000)
    expect(get).toHaveBeenCalledTimes(3)
    expect(get.mock.calls[0][0]).toBe(`/api/images/jobs/${JOB}`)
  })

  it('makes no request without a job id', async () => {
    const get = vi.spyOn(api, 'get')
    const { Wrapper } = wrapper()
    renderHook(() => useImageJob(null), { wrapper: Wrapper })
    await tick(10_000)
    expect(get).not.toHaveBeenCalled()
  })
})
