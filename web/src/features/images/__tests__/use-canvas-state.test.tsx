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
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

import { api } from '@/lib/api'

import {
  POSITION_SAVE_DELAY_MS,
  useCanvasState,
} from '../hooks/use-canvas-state'

const toast = vi.hoisted(() => ({ error: vi.fn(), success: vi.fn() }))
vi.mock('sonner', () => ({ toast: Object.assign(vi.fn(), toast) }))

const CANVAS = `cnv_${'a'.repeat(20)}`
const A = `img_${'a'.repeat(20)}`
const B = `img_${'b'.repeat(20)}`
const C = `img_${'c'.repeat(20)}`

type WireItem = { image_ref: string; x: number | null; y: number | null }

function wireCanvas(items: WireItem[]) {
  return {
    data: {
      success: true,
      data: {
        canvas: {
          id: CANVAS,
          name: null,
          item_count: items.length,
          cover_image_ref: items.at(-1)?.image_ref ?? null,
          created_at: 1_780_000_000,
          updated_at: 1_780_000_000,
          last_opened_at: 1_780_000_000,
          version: 1,
          items: items.map((item) => ({ ...item, added_at: 1_780_000_000 })),
        },
      },
    },
  }
}

function wireError(status: number, code: string) {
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

function setup(
  items: WireItem[] = [
    { image_ref: A, x: 10, y: 20 },
    { image_ref: B, x: null, y: null },
  ]
) {
  vi.spyOn(api, 'get').mockResolvedValue(wireCanvas(items))
  const put = vi
    .spyOn(api, 'put')
    .mockResolvedValue({ data: { success: true, data: {} } })
  const post = vi
    .spyOn(api, 'post')
    .mockResolvedValue({ data: { success: true, data: { items: [] } } })
  const del = vi
    .spyOn(api, 'delete')
    .mockResolvedValue({ data: { success: true, data: {} } })
  const client = new QueryClient({
    defaultOptions: { queries: { retry: false } },
  })
  const Wrapper = ({ children }: { children: ReactNode }) => (
    <QueryClientProvider client={client}>{children}</QueryClientProvider>
  )
  return { put, post, del, Wrapper }
}

beforeEach(() =>
  vi.useFakeTimers({
    toFake: ['setTimeout', 'clearTimeout', 'setInterval', 'clearInterval'],
  })
)
afterEach(() => {
  vi.useRealTimers()
  vi.restoreAllMocks()
  toast.error.mockClear()
})

const tick = (ms: number) =>
  act(async () => {
    await vi.advanceTimersByTimeAsync(ms)
  })

async function ready(enabled = true) {
  const env = setup()
  const view = renderHook(() => useCanvasState({ enabled }), {
    wrapper: env.Wrapper,
  })
  await tick(0)
  return { ...env, view }
}

describe('useCanvasState', () => {
  it('makes no request for a signed-out visitor', async () => {
    const env = setup()
    const { result } = renderHook(() => useCanvasState({ enabled: false }), {
      wrapper: env.Wrapper,
    })
    await tick(1000)
    expect(result.current.status).toBe('idle')
    expect(result.current.canvas).toBeNull()
    expect(api.get).not.toHaveBeenCalled()
  })

  it('loads the active canvas with its members and saved positions', async () => {
    const { view } = await ready()
    expect(view.result.current.status).toBe('ready')
    expect(view.result.current.members.ids).toEqual([A, B])
    expect(view.result.current.positions).toEqual({ [A]: [10, 20] })
  })

  it('moves a node at once and saves the moves of one burst in a single request', async () => {
    const { view, put } = await ready()
    act(() => view.result.current.setPosition(B, 100.4, 200.6))
    act(() => view.result.current.setPosition(B, 120, 210))
    act(() => view.result.current.setPosition(A, -5, 7))
    expect(view.result.current.positions).toEqual({
      [A]: [-5, 7],
      [B]: [120, 210],
    })
    expect(put).not.toHaveBeenCalled()

    await tick(POSITION_SAVE_DELAY_MS)
    expect(put).toHaveBeenCalledTimes(1)
    expect(put.mock.calls[0][0]).toBe(
      `/api/images/canvases/${CANVAS}/positions`
    )
    expect(put.mock.calls[0][1]).toEqual({
      positions: [
        { image_ref: B, x: 120, y: 210 },
        { image_ref: A, x: -5, y: 7 },
      ],
      reset: false,
    })
    // The saved positions are now the canvas's own: nothing is left to overlay.
    expect(view.result.current.positions).toEqual({
      [A]: [-5, 7],
      [B]: [120, 210],
    })
  })

  it('puts the node back and says so when the save fails', async () => {
    const { view, put } = await ready()
    put.mockRejectedValueOnce(wireError(500, 'IMAGE_INTERNAL'))
    act(() => view.result.current.setPosition(A, 300, 400))
    expect(view.result.current.positions[A]).toEqual([300, 400])

    await tick(POSITION_SAVE_DELAY_MS)
    expect(view.result.current.positions).toEqual({ [A]: [10, 20] })
    expect(toast.error).toHaveBeenCalledTimes(1)
  })

  it('ignores a move of an image that is not on the canvas', async () => {
    const { view, put } = await ready()
    act(() => view.result.current.setPosition(C, 1, 1))
    await tick(POSITION_SAVE_DELAY_MS)
    expect(put).not.toHaveBeenCalled()
  })

  it('tidies up with one reset request and forgets every saved position', async () => {
    const { view, put } = await ready()
    await act(async () => {
      await view.result.current.tidy()
    })
    expect(put).toHaveBeenCalledWith(
      `/api/images/canvases/${CANVAS}/positions`,
      { positions: [], reset: true },
      expect.anything()
    )
    expect(view.result.current.positions).toEqual({})
  })

  it('keeps the positions when "Tidy up" fails', async () => {
    const { view, put } = await ready()
    put.mockRejectedValueOnce(wireError(500, 'IMAGE_INTERNAL'))
    await act(async () => {
      await view.result.current.tidy()
    })
    expect(view.result.current.positions).toEqual({ [A]: [10, 20] })
    expect(toast.error).toHaveBeenCalledTimes(1)
  })

  it('removes a node at once and brings it back when the request fails', async () => {
    const { view, del } = await ready()
    del.mockRejectedValueOnce(wireError(500, 'IMAGE_INTERNAL'))
    let outcome: { ok: boolean } | undefined
    await act(async () => {
      outcome = await view.result.current.removeFromCanvas(A)
    })
    expect(outcome?.ok).toBe(false)
    expect(view.result.current.members.ids).toContain(A)
    expect(del.mock.calls[0][0]).toBe(
      `/api/images/canvases/${CANVAS}/items/${A}`
    )
  })

  it('removes a node and reports what it removed so Undo can restore its place', async () => {
    const { view } = await ready()
    const outcome = await act(async () =>
      view.result.current.removeFromCanvas(A)
    )
    expect(outcome).toMatchObject({
      ok: true,
      item: { imageId: A, x: 10, y: 20 },
    })
    expect(view.result.current.members.ids).not.toContain(A)
  })

  it('shows an added image at once and takes it off again when the canvas is full', async () => {
    const { view, post } = await ready()
    post.mockRejectedValueOnce(wireError(409, 'IMAGE_CANVAS_FULL'))
    const outcome = await act(async () =>
      view.result.current.addToCanvas(CANVAS, [C])
    )
    expect(outcome).toEqual({ ok: false, full: true })
    expect(view.result.current.members.ids).toEqual([A, B])
  })

  it('adds images 16 at a time and ignores malformed references', async () => {
    const { view, post } = await ready()
    const refs = Array.from(
      { length: 20 },
      (_, n) => `img_${String(n).padStart(20, 'd')}`
    )
    await act(async () => {
      await view.result.current.addToCanvas(CANVAS, [...refs, 'not-an-image'])
    })
    expect(post).toHaveBeenCalledTimes(2)
    expect(post.mock.calls[0][1]).toEqual({ image_refs: refs.slice(0, 16) })
    expect(post.mock.calls[1][1]).toEqual({ image_refs: refs.slice(16) })
  })
})
