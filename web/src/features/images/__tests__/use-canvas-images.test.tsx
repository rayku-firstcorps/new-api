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
import { afterEach, describe, expect, it, vi } from 'vitest'

import { api } from '@/lib/api'

import { useCanvasImages } from '../hooks/use-canvas-images'

const trackFeature = vi.hoisted(() => vi.fn())
vi.mock('@/lib/analytics', async (importOriginal) => ({
  ...(await importOriginal<typeof import('@/lib/analytics')>()),
  trackFeature,
}))

const id = (n: number) => `img_${String(n).padStart(20, 'a')}`

const wireImage = (n: number, sources: number[] = []) => ({
  public_id: id(n),
  kind: 'generate',
  prompt: `prompt ${n}`,
  model: 'm',
  size: '1024x1024',
  quality: 'standard',
  width: 1024,
  height: 1024,
  format: 'png',
  favorite: false,
  source_refs: sources.map(id),
  created_at: 1_780_000_000 + n,
})

type Link = [number, number]

function setup(members: number[], links: Link[]) {
  const wireLinks = { current: links }
  vi.spyOn(api, 'get').mockImplementation(async (url: string) => {
    if (url === '/api/images') {
      return {
        data: {
          success: true,
          data: { items: members.map((n) => wireImage(n)) },
        },
      }
    }
    if (url === '/api/images/links') {
      return {
        data: {
          success: true,
          data: {
            links: wireLinks.current.map(([from, to]) => ({
              from_ref: id(from),
              to_ref: id(to),
            })),
          },
        },
      }
    }
    throw new Error(`Unexpected GET ${url}`)
  })
  const post = vi.spyOn(api, 'post').mockResolvedValue({
    data: { success: true, data: { source_refs: [] } },
  })
  const del = vi
    .spyOn(api, 'delete')
    .mockResolvedValue({ data: { success: true, data: {} } })
  const client = new QueryClient({
    defaultOptions: { queries: { retry: false } },
  })
  const Wrapper = ({ children }: { children: ReactNode }) => (
    <QueryClientProvider client={client}>{children}</QueryClientProvider>
  )
  return { post, del, Wrapper }
}

function failure(code: string) {
  const error = new AxiosError('failed')
  error.response = {
    status: 422,
    data: { success: false, message: 'x', code },
    statusText: '',
    headers: {},
    config: {} as never,
  }
  return error
}

afterEach(() => {
  vi.restoreAllMocks()
  trackFeature.mockClear()
})

async function loaded(members: number[], links: Link[]) {
  const env = setup(members, links)
  const ids = members.map(id)
  const view = renderHook(
    () => useCanvasImages({ enabled: true, memberIds: ids }),
    { wrapper: env.Wrapper }
  )
  await waitFor(() =>
    expect(view.result.current.images).toHaveLength(members.length)
  )
  await waitFor(() =>
    expect(
      view.result.current.images.some((i) => i.sourceImageIds.length > 0)
    ).toBe(links.length > 0)
  )
  return { ...env, view }
}

const sourcesOf = (
  view: Awaited<ReturnType<typeof loaded>>['view'],
  n: number
) => view.result.current.images.find((i) => i.id === id(n))?.sourceImageIds

describe('useCanvasImages', () => {
  it('takes the sources of every image from the link map and keeps member order', async () => {
    const { view } = await loaded(
      [1, 2, 3],
      [
        [1, 2],
        [2, 3],
      ]
    )
    expect(view.result.current.images.map((i) => i.id)).toEqual([
      id(1),
      id(2),
      id(3),
    ])
    expect(sourcesOf(view, 2)).toEqual([id(1)])
    expect(sourcesOf(view, 3)).toEqual([id(2)])
    expect(view.result.current.status).toBe('ready')
  })

  it('counts a member without an image as missing once the lookup has finished', async () => {
    const env = setup([1], [])
    const { result } = renderHook(
      () => useCanvasImages({ enabled: true, memberIds: [id(1), id(7)] }),
      { wrapper: env.Wrapper }
    )
    await waitFor(() => expect(result.current.missingCount).toBe(1))
    expect(result.current.images.map((i) => i.id)).toEqual([id(1)])
  })

  it('makes no request while disabled and is ready with nothing on the canvas', () => {
    const env = setup([], [])
    const { result } = renderHook(
      () => useCanvasImages({ enabled: false, memberIds: [] }),
      { wrapper: env.Wrapper }
    )
    expect(result.current.status).toBe('ready')
    expect(api.get).not.toHaveBeenCalled()
  })

  it('refuses a link that would close a loop before asking the server', async () => {
    const { view, post } = await loaded(
      [1, 2, 3],
      [
        [1, 2],
        [2, 3],
      ]
    )
    let result: Awaited<ReturnType<typeof view.result.current.link>> | undefined
    await act(async () => {
      result = await view.result.current.link(id(3), id(1))
    })
    expect(result).toEqual({ ok: false, error: 'link_cycle' })
    expect(post).not.toHaveBeenCalled()
  })

  it('refuses a link to itself and a link that already exists, without a request', async () => {
    const { view, post } = await loaded([1, 2], [[1, 2]])
    await act(async () => {
      expect(await view.result.current.link(id(1), id(1))).toEqual({
        ok: false,
        error: 'link_self',
      })
      expect(await view.result.current.link(id(1), id(2))).toEqual({
        ok: false,
        error: 'link_exists',
      })
    })
    expect(post).not.toHaveBeenCalled()
  })

  it('refuses a ninth source for one image', async () => {
    const eight = [1, 2, 3, 4, 5, 6, 7, 8]
    const { view, post } = await loaded(
      [...eight, 9, 10],
      eight.map((n): Link => [n, 9])
    )
    await act(async () => {
      expect(await view.result.current.link(id(10), id(9))).toEqual({
        ok: false,
        error: 'link_limit',
      })
    })
    expect(post).not.toHaveBeenCalled()
  })

  it('shows a new link at once and posts it', async () => {
    const { view, post } = await loaded([1, 2], [])
    post.mockResolvedValueOnce({
      data: { success: true, data: { source_refs: [id(1)] } },
    })
    await act(async () => {
      expect(await view.result.current.link(id(1), id(2))).toEqual({ ok: true })
    })
    expect(post.mock.calls[0][0]).toBe('/api/images/links')
    expect(post.mock.calls[0][1]).toEqual({ from_ref: id(1), to_ref: id(2) })
    expect(trackFeature).toHaveBeenCalledTimes(1)
    expect(trackFeature).toHaveBeenCalledWith('images.link_created')
  })

  it('takes a rejected link back and reports the rule the server named', async () => {
    const { view, post } = await loaded([1, 2], [])
    post.mockRejectedValueOnce(failure('IMAGE_LINK_CYCLE'))
    let result: Awaited<ReturnType<typeof view.result.current.link>> | undefined
    await act(async () => {
      result = await view.result.current.link(id(1), id(2))
    })
    expect(result).toEqual({ ok: false, error: 'link_cycle' })
    expect(trackFeature).not.toHaveBeenCalled()
    await waitFor(() => expect(sourcesOf(view, 2)).toEqual([]))
  })

  it('removes a link with the two refs in the query and brings it back when the request fails', async () => {
    const { view, del } = await loaded([1, 2], [[1, 2]])
    await act(async () => {
      expect(await view.result.current.unlink(id(1), id(2))).toEqual({
        ok: true,
      })
    })
    expect(del.mock.calls[0][0]).toBe('/api/images/links')
    expect(del.mock.calls[0][1]).toMatchObject({
      params: { from_ref: id(1), to_ref: id(2) },
    })

    del.mockRejectedValueOnce(failure('IMAGE_INTERNAL'))
    const failed = await loaded([1, 2], [[1, 2]])
    failed.del.mockRejectedValueOnce(failure('IMAGE_INTERNAL'))
    await act(async () => {
      expect(await failed.view.result.current.unlink(id(1), id(2))).toEqual({
        ok: false,
        error: 'failed',
      })
    })
    await waitFor(() => expect(sourcesOf(failed.view, 2)).toEqual([id(1)]))
  })

  it('cannot unlink an image that is not loaded', async () => {
    const { view, del } = await loaded([1], [])
    await act(async () => {
      expect(await view.result.current.unlink(id(5), id(6))).toEqual({
        ok: false,
        error: 'link_missing',
      })
    })
    expect(del).not.toHaveBeenCalled()
  })
})
