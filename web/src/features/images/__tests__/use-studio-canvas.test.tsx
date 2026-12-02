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

import { useStudioCanvas } from '../hooks/use-studio-canvas'
import type { GeneratedImage } from '../types'

type ToastOptions = { action?: { label: string; onClick: () => void } }
const toast = vi.hoisted(() => ({
  error: vi.fn(),
  success: vi.fn(),
  info: vi.fn(),
  plain: vi.fn(),
}))
vi.mock('sonner', () => ({
  toast: Object.assign((...args: unknown[]) => toast.plain(...args), toast),
}))

const CANVAS = `cnv_${'a'.repeat(20)}`
const id = (n: number) => `img_${String(n).padStart(20, 'a')}`

const wireImage = (n: number) => ({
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
  source_refs: [],
  created_at: 1_780_000_000 + n,
})

function failure(status: number, code: string) {
  const error = new AxiosError('failed')
  error.response = {
    status,
    data: { success: false, message: 'x', code },
    statusText: '',
    headers: {},
    config: {} as never,
  }
  return error
}

function setup() {
  const ok = (data: unknown) => ({ data: { success: true, data } })
  // What the server holds: a removal really takes the member off the canvas.
  const server = { removed: false }
  vi.spyOn(api, 'get').mockImplementation(async (url: string) => {
    if (url === '/api/images/canvases/active') {
      return ok({
        canvas: {
          id: CANVAS,
          name: null,
          item_count: server.removed ? 0 : 1,
          cover_image_ref: server.removed ? null : id(1),
          created_at: 1_780_000_000,
          updated_at: 1_780_000_000,
          last_opened_at: 1_780_000_000,
          version: 1,
          items: server.removed
            ? []
            : [{ image_ref: id(1), x: 40, y: 60, added_at: 1_780_000_001 }],
        },
      })
    }
    if (url === '/api/images') return ok({ items: [wireImage(1)] })
    if (url === '/api/images/links') return ok({ links: [] })
    throw new Error(`Unexpected GET ${url}`)
  })
  const post = vi.spyOn(api, 'post').mockResolvedValue(ok({ items: [] }))
  const put = vi.spyOn(api, 'put').mockResolvedValue(ok({}))
  const del = vi.spyOn(api, 'delete').mockImplementation(async () => {
    server.removed = true
    return ok({})
  })
  const client = new QueryClient({
    defaultOptions: { queries: { retry: false } },
  })
  const Wrapper = ({ children }: { children: ReactNode }) => (
    <QueryClientProvider client={client}>{children}</QueryClientProvider>
  )
  return { post, put, del, Wrapper }
}

async function ready() {
  const env = setup()
  const view = renderHook(
    () => useStudioCanvas({ signedIn: true, resolving: false, jobs: [] }),
    { wrapper: env.Wrapper }
  )
  await waitFor(() => expect(view.result.current.images).toHaveLength(1))
  return { ...env, view }
}

afterEach(() => {
  vi.restoreAllMocks()
  for (const fn of Object.values(toast)) fn.mockClear()
})

describe('useStudioCanvas', () => {
  it('is loading while the session resolves and ready with nothing for a visitor', () => {
    const env = setup()
    const resolving = renderHook(
      () => useStudioCanvas({ signedIn: false, resolving: true, jobs: [] }),
      { wrapper: env.Wrapper }
    )
    expect(resolving.result.current.status).toBe('loading')
    const visitor = renderHook(
      () => useStudioCanvas({ signedIn: false, resolving: false, jobs: [] }),
      { wrapper: env.Wrapper }
    )
    expect(visitor.result.current.status).toBe('ready')
    expect(visitor.result.current.graph.nodes).toHaveLength(0)
    expect(api.get).not.toHaveBeenCalled()
  })

  it('removes a node, offers Undo and puts the node back at its old place', async () => {
    const { view, del, post, put } = await ready()
    const image = view.result.current.images[0] as GeneratedImage
    await act(async () => {
      await view.result.current.removeNode(image)
    })
    expect(del.mock.calls[0][0]).toBe(
      `/api/images/canvases/${CANVAS}/items/${id(1)}`
    )
    expect(view.result.current.memberIds.has(id(1))).toBe(false)
    expect(toast.plain).toHaveBeenCalledTimes(1)
    const options = toast.plain.mock.calls[0][1] as ToastOptions
    expect(options.action?.label).toBe('Undo')

    await act(async () => {
      options.action?.onClick()
    })
    await waitFor(() =>
      expect(post).toHaveBeenCalledWith(
        `/api/images/canvases/${CANVAS}/items`,
        { image_refs: [id(1)] },
        expect.anything()
      )
    )
    await waitFor(() =>
      expect(put).toHaveBeenCalledWith(
        `/api/images/canvases/${CANVAS}/positions`,
        { positions: [{ image_ref: id(1), x: 40, y: 60 }], reset: false },
        expect.anything()
      )
    )
    expect(toast.success).toHaveBeenCalledWith('Back on the canvas')
  })

  it('says so and keeps the node when the removal fails', async () => {
    const { view, del } = await ready()
    del.mockRejectedValueOnce(failure(500, 'IMAGE_INTERNAL'))
    await act(async () => {
      await view.result.current.removeNode(
        view.result.current.images[0] as GeneratedImage
      )
    })
    expect(toast.error).toHaveBeenCalledWith(
      "Couldn't remove the image from the canvas."
    )
    expect(view.result.current.memberIds.has(id(1))).toBe(true)
  })

  it('shows a picked image at once and puts it on the canvas', async () => {
    const { view, post } = await ready()
    const picked = {
      ...(view.result.current.images[0] as GeneratedImage),
      id: id(2),
    }
    act(() => view.result.current.pin(picked))
    expect(view.result.current.memberIds.has(id(2))).toBe(true)
    await waitFor(() =>
      expect(post).toHaveBeenCalledWith(
        `/api/images/canvases/${CANVAS}/items`,
        { image_refs: [id(2)] },
        expect.anything()
      )
    )
  })

  it('does not add an image twice', async () => {
    const { view, post } = await ready()
    act(() =>
      view.result.current.pin(view.result.current.images[0] as GeneratedImage)
    )
    expect(post).not.toHaveBeenCalled()
  })

  it('tells the user the canvas is full and does not keep the image', async () => {
    const { view, post } = await ready()
    post.mockRejectedValueOnce(failure(409, 'IMAGE_CANVAS_FULL'))
    await act(async () => {
      view.result.current.addSources([id(5)])
    })
    await waitFor(() => expect(toast.error).toHaveBeenCalledTimes(1))
    expect(toast.error.mock.calls[0][0]).toMatch(/This canvas is full/)
    expect(view.result.current.memberIds.has(id(5))).toBe(false)
  })

  it('offers Retry when adding an image fails for another reason', async () => {
    const { view, post } = await ready()
    post.mockRejectedValueOnce(failure(500, 'IMAGE_INTERNAL'))
    await act(async () => {
      view.result.current.addSources([id(5)])
    })
    await waitFor(() => expect(toast.error).toHaveBeenCalledTimes(1))
    expect(toast.error.mock.calls[0][0]).toBe(
      "Couldn't add the image to the canvas."
    )
    const options = toast.error.mock.calls[0][1] as ToastOptions
    expect(options.action?.label).toBe('Retry')
  })
})
