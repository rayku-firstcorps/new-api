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
import type { ReactNode } from 'react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

import { api } from '@/lib/api'
import { useAuthStore } from '@/stores/auth-store'

import { useJobTracker } from '../hooks/use-job-tracker'

const RUNNING = 'job_aaaaaaaaaaaaaaaaaaaa'
const QUEUED = 'job_bbbbbbbbbbbbbbbbbbbb'
const DONE = 'job_cccccccccccccccccccc'

const wireJob = (id: string, status: string) => ({
  public_id: id,
  status,
  n: 1,
  created_at: 1_780_000_000,
  result_refs: status === 'succeeded' ? ['img_abcdefghij0123456789'] : [],
})

/** Serves the active list and each job's poll from a mutable table of statuses. */
function stubJobs(table: Record<string, string>) {
  return vi.spyOn(api, 'get').mockImplementation(async (url: string) => {
    if (url === '/api/images/jobs') {
      return {
        data: {
          success: true,
          data: {
            items: Object.entries(table).map(([id, s]) => wireJob(id, s)),
          },
        },
      }
    }
    if (url === '/api/user/self') {
      return { data: { success: true, data: { quota: 4321 } } }
    }
    const id = url.split('/').pop() ?? ''
    return {
      data: { success: true, data: wireJob(id, table[id] ?? 'running') },
    }
  })
}

function setup(signedIn = true) {
  const client = new QueryClient({
    defaultOptions: { queries: { retry: false } },
  })
  return renderHook(() => useJobTracker({ signedIn }), {
    wrapper: ({ children }: { children: ReactNode }) => (
      <QueryClientProvider client={client}>{children}</QueryClientProvider>
    ),
  })
}

beforeEach(() =>
  useAuthStore.setState((s) => ({
    auth: {
      ...s.auth,
      user: { id: 1, username: 'u', role: 1, quota: 0 },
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

describe('useJobTracker', () => {
  it('restores the queued and running jobs of the server after a reload and skips finished ones', async () => {
    stubJobs({ [RUNNING]: 'running', [QUEUED]: 'queued', [DONE]: 'succeeded' })
    const { result } = setup()

    await waitFor(() => expect(result.current.jobs).toHaveLength(2))
    expect(result.current.jobs.map((j) => j.id).sort()).toEqual(
      [RUNNING, QUEUED].sort()
    )
    await waitFor(() =>
      expect(result.current.jobs.every((j) => j.job !== undefined)).toBe(true)
    )
  })

  it('does not ask the server for jobs while signed out', () => {
    const get = stubJobs({ [RUNNING]: 'running' })
    const { result } = setup(false)

    expect(result.current.jobs).toEqual([])
    expect(get).not.toHaveBeenCalled()
  })

  it('hides a dismissed job', async () => {
    stubJobs({ [RUNNING]: 'running' })
    const { result } = setup()
    await waitFor(() => expect(result.current.jobs).toHaveLength(1))

    act(() => result.current.dismiss(RUNNING))

    expect(result.current.jobs).toHaveLength(0)
  })

  it('asks the browser to confirm closing the page while a job is unfinished', async () => {
    stubJobs({ [RUNNING]: 'running' })
    const { result } = setup()
    await waitFor(() => expect(result.current.unfinished).toBe(true))

    const event = new Event('beforeunload', { cancelable: true })
    window.dispatchEvent(event)
    expect(event.defaultPrevented).toBe(true)

    act(() => result.current.dismiss(RUNNING))
    const after = new Event('beforeunload', { cancelable: true })
    window.dispatchEvent(after)
    expect(after.defaultPrevented).toBe(false)
  })

  it('refreshes the wallet balance once when a tracked job has finished', async () => {
    const get = stubJobs({ [DONE]: 'succeeded' })
    const { result } = setup()

    act(() => result.current.track(DONE))

    await waitFor(() =>
      expect(useAuthStore.getState().auth.user?.quota).toBe(4321)
    )
    const selfCalls = get.mock.calls.filter(([url]) => url === '/api/user/self')
    expect(selfCalls).toHaveLength(1)
  })
})
