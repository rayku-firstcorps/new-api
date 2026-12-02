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
import { renderHook, waitFor } from '@testing-library/react'
import type { ReactNode } from 'react'
import { afterEach, describe, expect, it, vi } from 'vitest'

import { api } from '@/lib/api'
import { useAuthStore, type AuthUser } from '@/stores/auth-store'

import { useImagesAccess } from '../hooks/use-images-access'

function wrapper() {
  const client = new QueryClient({
    defaultOptions: { queries: { retry: false } },
  })
  return function Wrapper(props: { children: ReactNode }) {
    return (
      <QueryClientProvider client={client}>
        {props.children}
      </QueryClientProvider>
    )
  }
}

const user = (quota?: number): AuthUser => ({
  id: 1,
  username: 'u',
  role: 1,
  quota,
})

function setAuth(state: {
  user: AuthUser | null
  bootstrap: 'idle' | 'checking' | 'complete'
}) {
  useAuthStore.setState((s) => ({
    auth: { ...s.auth, user: state.user, bootstrapState: state.bootstrap },
  }))
}

const subscriptions = (items: { total: number; used: number }[]) => ({
  data: {
    success: true,
    data: {
      billing_preference: 'wallet_first',
      all_subscriptions: [],
      subscriptions: items.map((i) => ({
        subscription: { amount_total: i.total, amount_used: i.used },
      })),
    },
  },
})

afterEach(() => {
  setAuth({ user: null, bootstrap: 'idle' })
})

describe('useImagesAccess', () => {
  it('is loading while the session resolves', () => {
    setAuth({ user: null, bootstrap: 'checking' })
    const { result } = renderHook(() => useImagesAccess(), {
      wrapper: wrapper(),
    })
    expect(result.current).toEqual({
      access: 'loading',
      signedIn: false,
      readOnly: true,
    })
  })

  it('is signed_out and read-only once the session is known to be absent, with no request', () => {
    const get = vi.spyOn(api, 'get')
    setAuth({ user: null, bootstrap: 'complete' })
    const { result } = renderHook(() => useImagesAccess(), {
      wrapper: wrapper(),
    })
    expect(result.current).toEqual({
      access: 'signed_out',
      signedIn: false,
      readOnly: true,
    })
    expect(get).not.toHaveBeenCalled()
  })

  it('is ok for a user with wallet quota, without asking about subscriptions', () => {
    const get = vi.spyOn(api, 'get')
    setAuth({ user: user(1000), bootstrap: 'complete' })
    const { result } = renderHook(() => useImagesAccess(), {
      wrapper: wrapper(),
    })
    expect(result.current).toEqual({
      access: 'ok',
      signedIn: true,
      readOnly: false,
    })
    expect(get).not.toHaveBeenCalled()
  })

  it('checks the subscriptions when the wallet is empty and is ok with quota left', async () => {
    vi.spyOn(api, 'get').mockResolvedValue(
      subscriptions([{ total: 100, used: 10 }])
    )
    setAuth({ user: user(0), bootstrap: 'complete' })
    const { result } = renderHook(() => useImagesAccess(), {
      wrapper: wrapper(),
    })
    expect(result.current.access).toBe('loading')
    await waitFor(() => expect(result.current.access).toBe('ok'))
  })

  it('is no_quota when the wallet and every subscription are used up', async () => {
    vi.spyOn(api, 'get').mockResolvedValue(
      subscriptions([{ total: 10, used: 10 }])
    )
    setAuth({ user: user(0), bootstrap: 'complete' })
    const { result } = renderHook(() => useImagesAccess(), {
      wrapper: wrapper(),
    })
    await waitFor(() => expect(result.current.access).toBe('no_quota'))
    expect(result.current.readOnly).toBe(false)
  })

  it('lets the user through when the subscription lookup fails (the server decides)', async () => {
    vi.spyOn(api, 'get').mockRejectedValue(new Error('network'))
    setAuth({ user: user(undefined), bootstrap: 'complete' })
    const { result } = renderHook(() => useImagesAccess(), {
      wrapper: wrapper(),
    })
    await waitFor(() => expect(result.current.access).toBe('ok'))
  })
})
