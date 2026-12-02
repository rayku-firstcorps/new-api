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
import {
  QueryClient,
  QueryClientProvider,
  type InfiniteData,
} from '@tanstack/react-query'
import { act, renderHook, waitFor } from '@testing-library/react'
import type { ReactNode } from 'react'
import { afterEach, describe, expect, it, vi } from 'vitest'

import { api } from '@/lib/api'

import { imageKeys } from '../hooks/query-keys'
import {
  useDeleteImages,
  useToggleFavorite,
} from '../hooks/use-image-mutations'
import { DEFAULT_IMAGE_QUERY } from '../lib/image-gallery'
import type { GeneratedImage, ImagePage } from '../types'

const A = 'img_aaaaaaaaaaaaaaaaaaaa'
const B = 'img_bbbbbbbbbbbbbbbbbbbb'

const image = (id: string): GeneratedImage => ({
  id,
  jobId: null,
  createdAt: '2026-01-01T00:00:00.000Z',
  model: 'm',
  prompt: 'p',
  kind: 'generate',
  sourceImageIds: [],
  size: '',
  quality: '',
  width: 1,
  height: 1,
  format: 'png',
  thumbUrl: '',
  url: '',
  bytes: null,
  favorite: false,
  sample: false,
  quota: null,
  requestId: null,
})

const query = { ...DEFAULT_IMAGE_QUERY, scope: 'mine' as const }
const listKey = imageKeys.list(query)

function setup() {
  const client = new QueryClient({
    defaultOptions: { queries: { retry: false }, mutations: { retry: false } },
  })
  const pages: InfiniteData<ImagePage, string | null> = {
    pageParams: [null],
    pages: [{ images: [image(A), image(B)], nextCursor: null, total: 2 }],
  }
  client.setQueryData(listKey, pages)
  const wrapper = ({ children }: { children: ReactNode }) => (
    <QueryClientProvider client={client}>{children}</QueryClientProvider>
  )
  const read = () =>
    client.getQueryData<InfiniteData<ImagePage, string | null>>(listKey)
      ?.pages[0].images ?? []
  return { client, wrapper, read }
}

afterEach(() => vi.restoreAllMocks())

describe('useToggleFavorite', () => {
  it('flips the card at once and keeps it when the request succeeds', async () => {
    const { wrapper, read } = setup()
    let finish!: () => void
    vi.spyOn(api, 'patch').mockImplementation(
      () =>
        new Promise((resolve) => {
          finish = () =>
            resolve({
              data: {
                success: true,
                data: {
                  public_id: A,
                  created_at: 1_780_000_000,
                  favorite: true,
                },
              },
            })
        })
    )
    // The refetch after settling must not undo the optimistic value in this test.
    vi.spyOn(api, 'get').mockResolvedValue({
      data: { success: true, data: { items: [] } },
    })
    const { result } = renderHook(() => useToggleFavorite(), { wrapper })

    act(() => result.current.mutate({ id: A, favorite: true }))
    await waitFor(() =>
      expect(read().find((i) => i.id === A)?.favorite).toBe(true)
    )
    expect(read().find((i) => i.id === B)?.favorite).toBe(false)

    act(() => finish())
    await waitFor(() => expect(result.current.isSuccess).toBe(true))
    expect(api.patch).toHaveBeenCalledWith(`/api/images/${A}`, {
      favorite: true,
    })
  })

  it('rolls the card back when the request fails', async () => {
    const { wrapper, read } = setup()
    vi.spyOn(api, 'patch').mockRejectedValue(new Error('network'))
    vi.spyOn(api, 'get').mockResolvedValue({
      data: { success: true, data: { items: [] } },
    })
    const { result } = renderHook(() => useToggleFavorite(), { wrapper })

    act(() => result.current.mutate({ id: A, favorite: true }))
    await waitFor(() => expect(result.current.isError).toBe(true))
    expect(read().find((i) => i.id === A)?.favorite).toBe(false)
  })
})

describe('useDeleteImages', () => {
  it('removes the cards at once and brings them back when the request fails', async () => {
    const { wrapper, read } = setup()
    vi.spyOn(api, 'post').mockRejectedValue(new Error('network'))
    vi.spyOn(api, 'get').mockResolvedValue({
      data: { success: true, data: { items: [] } },
    })
    const { result } = renderHook(() => useDeleteImages(), { wrapper })

    act(() => result.current.mutate([A]))
    await waitFor(() => expect(result.current.isError).toBe(true))
    expect(read().map((i) => i.id)).toEqual([A, B])
  })

  it('keeps the cards removed when the request succeeds', async () => {
    const { wrapper, read } = setup()
    vi.spyOn(api, 'post').mockResolvedValue({
      data: { success: true, data: null },
    })
    vi.spyOn(api, 'get').mockResolvedValue({
      data: { success: true, data: { items: [] } },
    })
    const { result } = renderHook(() => useDeleteImages(), { wrapper })

    act(() => result.current.mutate([A]))
    await waitFor(() => expect(result.current.isSuccess).toBe(true))
    expect(read().map((i) => i.id)).toEqual([B])
  })
})
