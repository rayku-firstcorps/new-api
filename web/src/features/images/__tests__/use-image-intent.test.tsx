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

import { useImageIntent } from '../hooks/use-image-intent'
import type { StudioSearch } from '../lib/search'

const router = vi.hoisted(() => ({
  navigate: vi.fn(),
  searchStr: '',
}))
vi.mock('@tanstack/react-router', () => ({
  useNavigate: () => router.navigate,
  useRouterState: (opts: {
    select: (s: { location: { searchStr: string } }) => unknown
  }) => opts.select({ location: { searchStr: router.searchStr } }),
}))
const toast = vi.hoisted(() => ({ error: vi.fn() }))
vi.mock('sonner', () => ({ toast }))

const A = `img_${'a'.repeat(20)}`

const wireImage = {
  public_id: A,
  kind: 'generate',
  prompt: 'a kite',
  model: 'm',
  size: '1024x1024',
  quality: 'low',
  width: 1,
  height: 1,
  format: 'png',
  favorite: false,
  source_refs: [],
  created_at: 1_780_000_000,
}

function setup(args: {
  search: StudioSearch
  searchStr?: string
  ready?: boolean
  signedIn?: boolean
}) {
  router.searchStr = args.searchStr ?? ''
  const onEdit = vi.fn()
  const onUse = vi.fn()
  const client = new QueryClient({
    defaultOptions: { queries: { retry: false } },
  })
  const Wrapper = ({ children }: { children: ReactNode }) => (
    <QueryClientProvider client={client}>{children}</QueryClientProvider>
  )
  const view = renderHook(
    (props: { ready: boolean }) =>
      useImageIntent({
        search: args.search,
        signedIn: args.signedIn ?? true,
        resolving: false,
        ready: props.ready,
        onEdit,
        onUse,
      }),
    { wrapper: Wrapper, initialProps: { ready: args.ready ?? true } }
  )
  return { onEdit, onUse, view }
}

afterEach(() => {
  vi.restoreAllMocks()
  router.navigate.mockClear()
  toast.error.mockClear()
})

describe('useImageIntent', () => {
  it('fetches the image once and hands it to the edit handler', async () => {
    const get = vi.spyOn(api, 'get').mockResolvedValue({
      data: { success: true, data: wireImage },
    })
    const { onEdit, onUse } = setup({ search: { edit: A } })
    await waitFor(() => expect(onEdit).toHaveBeenCalledTimes(1))
    expect(onEdit.mock.calls[0][0]).toMatchObject({ id: A, prompt: 'a kite' })
    expect(onUse).not.toHaveBeenCalled()
    expect(get).toHaveBeenCalledTimes(1)
    expect(get.mock.calls[0][0]).toBe(`/api/images/${A}`)
  })

  it('hands the image to the use handler for ?use=', async () => {
    vi.spyOn(api, 'get').mockResolvedValue({
      data: { success: true, data: wireImage },
    })
    const { onEdit, onUse } = setup({ search: { use: A } })
    await waitFor(() => expect(onUse).toHaveBeenCalledTimes(1))
    expect(onEdit).not.toHaveBeenCalled()
  })

  it('waits until the composer and the canvas are ready', async () => {
    vi.spyOn(api, 'get').mockResolvedValue({
      data: { success: true, data: wireImage },
    })
    const { onEdit, view } = setup({ search: { edit: A }, ready: false })
    await waitFor(() => expect(api.get).toHaveBeenCalled())
    expect(onEdit).not.toHaveBeenCalled()
    view.rerender({ ready: true })
    await waitFor(() => expect(onEdit).toHaveBeenCalledTimes(1))
  })

  it('removes the intent from the address bar with a replace and keeps the other parameters', () => {
    vi.spyOn(api, 'get').mockResolvedValue({
      data: { success: true, data: wireImage },
    })
    setup({ search: { edit: A }, searchStr: `?edit=${A}&image=${A}` })
    expect(router.navigate).toHaveBeenCalledTimes(1)
    const call = router.navigate.mock.calls[0][0] as {
      to: string
      replace: boolean
      search: (prev: Record<string, unknown>) => Record<string, unknown>
    }
    expect(call.to).toBe('/images')
    expect(call.replace).toBe(true)
    expect(call.search({ edit: A, use: A, image: A })).toEqual({
      edit: undefined,
      use: undefined,
      image: A,
    })
  })

  it('drops a malformed intent from the address bar without looking anything up', () => {
    const get = vi.spyOn(api, 'get')
    const { onEdit, onUse } = setup({
      search: {},
      searchStr: '?edit=%3Cscript%3Ealert(1)%3C%2Fscript%3E',
    })
    expect(router.navigate).toHaveBeenCalledTimes(1)
    expect(get).not.toHaveBeenCalled()
    expect(onEdit).not.toHaveBeenCalled()
    expect(onUse).not.toHaveBeenCalled()
  })

  it('says so once when the image does not exist', async () => {
    const error = Object.assign(new Error('missing'), {
      isAxiosError: true,
      response: {
        status: 404,
        data: { success: false, code: 'IMAGE_NOT_FOUND' },
      },
    })
    vi.spyOn(api, 'get').mockRejectedValue(error)
    const { onEdit } = setup({ search: { edit: A } })
    await waitFor(() => expect(toast.error).toHaveBeenCalledTimes(1))
    expect(onEdit).not.toHaveBeenCalled()
  })

  it('does not ask the server for a visitor’s own image', () => {
    const get = vi.spyOn(api, 'get')
    const { onEdit } = setup({ search: { edit: A }, signedIn: false })
    expect(get).not.toHaveBeenCalled()
    expect(onEdit).not.toHaveBeenCalled()
  })
})
