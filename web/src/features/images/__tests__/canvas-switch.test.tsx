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

import { useCanvasSwitch } from '../hooks/use-canvas-switch'
import { useActiveCanvas } from '../hooks/use-canvases'
import type { TrackedJob } from '../hooks/use-job-tracker'
import type { ImageJob } from '../types'
import {
  canvasId,
  installCanvasServer,
  newServer,
  type FakeServer,
} from './canvas-server'

type ToastOptions = {
  description?: string
  action?: { label: string; onClick: () => void }
  cancel?: { label: string; onClick: () => void }
}
const toast = vi.hoisted(() => ({
  error: vi.fn(),
  success: vi.fn(),
  plain: vi.fn(),
}))
vi.mock('sonner', () => ({
  toast: Object.assign((...args: unknown[]) => toast.plain(...args), toast),
}))

const trackFeature = vi.hoisted(() => vi.fn())
vi.mock('@/lib/analytics', async (importOriginal) => ({
  ...(await importOriginal<typeof import('@/lib/analytics')>()),
  trackFeature,
}))

let visibility = 'visible'
beforeEach(() => {
  visibility = 'visible'
  Object.defineProperty(document, 'visibilityState', {
    configurable: true,
    get: () => visibility,
  })
})
afterEach(() => {
  vi.restoreAllMocks()
  for (const fn of Object.values(toast)) fn.mockClear()
  trackFeature.mockClear()
})

const runningJob = (canvas: string | null): TrackedJob => ({
  id: 'job_1',
  unreachable: false,
  job: {
    id: 'job_1',
    createdAt: '2026-12-01T00:00:00.000Z',
    kind: 'generate',
    status: 'running',
    failureReason: null,
    prompt: 'a red kite',
    model: 'm',
    size: '1024x1024',
    quality: 'low',
    count: 1,
    sourceRef: null,
    canvasId: canvas,
    requestId: null,
    quota: null,
    resultRefs: [],
    startedAt: null,
    finishedAt: null,
  } satisfies ImageJob,
})

function setup(server: FakeServer, jobs: TrackedJob[] = []) {
  installCanvasServer(server)
  const flush = vi.fn(async () => {})
  const onCleared = vi.fn()
  const client = new QueryClient({
    defaultOptions: { queries: { retry: false } },
  })
  const wrapper = (props: { children: ReactNode }) => (
    <QueryClientProvider client={client}>{props.children}</QueryClientProvider>
  )
  const view = renderHook(
    () => {
      const active = useActiveCanvas(true)
      const switcher = useCanvasSwitch({
        signedIn: true,
        canvas: active.data ?? null,
        jobs,
        flush,
        onCleared,
      })
      return { active: active.data ?? null, switcher }
    },
    { wrapper }
  )
  return { ...view, flush, onCleared, client }
}

const clearPosts = (server: FakeServer) =>
  server.calls.filter(
    (c) => c.method === 'POST' && c.url === '/api/images/canvases'
  )

describe('New canvas', () => {
  it('starts a new canvas against the one on screen and keeps the old one in History', async () => {
    const server = newServer([{ n: 1, name: 'Spring set', members: [1, 2] }])
    const { result, flush, onCleared } = setup(server)
    await waitFor(() => expect(result.current.active).not.toBeNull())

    await act(() => result.current.switcher.newCanvas())

    expect(clearPosts(server)).toHaveLength(1)
    expect(clearPosts(server)[0].body).toEqual({
      previous_canvas_id: canvasId(1),
    })
    expect(flush).toHaveBeenCalledTimes(1)
    expect(onCleared).toHaveBeenCalledTimes(1)
    expect(trackFeature).toHaveBeenCalledWith('images.canvas_cleared')
    await waitFor(() => expect(result.current.active?.id).toBe(canvasId(2)))
    expect(result.current.active?.items).toEqual([])
    expect(server.canvases.map((c) => c.name)).toContain('Spring set')
    expect(result.current.switcher.announcement).toBe(
      'Started a new empty canvas.'
    )
    expect(result.current.switcher.focusTick).toBe(1)
  })

  it('tells the viewer where the old canvas went, with Undo and a way to open History', async () => {
    const server = newServer([{ n: 1, name: 'Spring set', members: [1] }])
    const { result } = setup(server)
    await waitFor(() => expect(result.current.active).not.toBeNull())

    await act(() => result.current.switcher.newCanvas())

    expect(toast.plain).toHaveBeenCalledTimes(1)
    const [message, options] = toast.plain.mock.calls[0] as [
      string,
      ToastOptions,
    ]
    expect(message).toBe('New canvas started. "Spring set" is in History.')
    expect(options.action?.label).toBe('Undo')
    expect(options.cancel?.label).toBe('Open history')
    expect(options.description).toBeUndefined()

    act(() => options.cancel?.onClick())
    expect(result.current.switcher.historyOpen).toBe(true)
  })

  it('names an untitled canvas as "Untitled canvas" in the toast', async () => {
    const server = newServer([{ n: 1, name: null, members: [1] }])
    const { result } = setup(server)
    await waitFor(() => expect(result.current.active).not.toBeNull())

    await act(() => result.current.switcher.newCanvas())

    expect(toast.plain.mock.calls[0][0]).toBe(
      'New canvas started. "Untitled canvas" is in History.'
    )
  })

  it('says that running requests still add their images to the old canvas', async () => {
    const server = newServer([{ n: 1, name: 'Spring set', members: [1] }])
    const { result } = setup(server, [runningJob(canvasId(1))])
    await waitFor(() => expect(result.current.active).not.toBeNull())

    await act(() => result.current.switcher.newCanvas())

    const options = toast.plain.mock.calls[0][1] as ToastOptions
    expect(options.description).toBe(
      'Requests in progress will still add their images to "Spring set".'
    )
  })

  it('does not mention a running request that belongs to another canvas', async () => {
    const server = newServer([{ n: 1, name: 'Spring set', members: [1] }])
    const { result } = setup(server, [runningJob(canvasId(7))])
    await waitFor(() => expect(result.current.active).not.toBeNull())

    await act(() => result.current.switcher.newCanvas())

    expect(
      (toast.plain.mock.calls[0][1] as ToastOptions).description
    ).toBeUndefined()
  })

  it('sends one request when the button is pressed twice in a row', async () => {
    const server = newServer([{ n: 1, members: [1] }])
    const { result } = setup(server)
    await waitFor(() => expect(result.current.active).not.toBeNull())

    await act(async () => {
      await Promise.all([
        result.current.switcher.newCanvas(),
        result.current.switcher.newCanvas(),
      ])
    })

    expect(clearPosts(server)).toHaveLength(1)
    expect(server.canvases).toHaveLength(2)
  })

  it('only names the canvas on screen when it is already empty, without a request', async () => {
    const server = newServer([{ n: 1, members: [] }])
    const { result, onCleared } = setup(server)
    await waitFor(() => expect(result.current.active).not.toBeNull())

    await act(() => result.current.switcher.newCanvas())

    expect(clearPosts(server)).toHaveLength(0)
    expect(onCleared).not.toHaveBeenCalled()
    expect(toast.plain).not.toHaveBeenCalled()
    expect(result.current.switcher.naming).toBe(true)
    expect(result.current.switcher.focusTick).toBe(1)
  })

  it('asks for the name of the canvas it just made, and stops asking once another one is opened', async () => {
    const server = newServer([
      { n: 1, name: 'Spring set', members: [1] },
      { n: 3, name: 'Old', members: [3] },
    ])
    const { result } = setup(server)
    await waitFor(() => expect(result.current.active).not.toBeNull())
    expect(result.current.switcher.naming).toBe(false)

    await act(() => result.current.switcher.newCanvas())
    await waitFor(() => expect(result.current.active?.id).toBe(canvasId(4)))
    expect(result.current.switcher.naming).toBe(true)

    await act(() => result.current.switcher.openCanvas(canvasId(3)))
    await waitFor(() => expect(result.current.active?.id).toBe(canvasId(3)))
    expect(result.current.switcher.naming).toBe(false)
  })

  it('reports the limit through atLimit once the list holds 200 canvases', async () => {
    const server = newServer([{ n: 1, members: [1] }])
    server.totalOverride = 200
    const { result } = setup(server)

    await waitFor(() => expect(result.current.switcher.atLimit).toBe(true))
  })

  it('Undo opens the old canvas again and leaves no empty canvas behind', async () => {
    const server = newServer([{ n: 1, name: 'Spring set', members: [1, 2] }])
    const { result } = setup(server)
    await waitFor(() => expect(result.current.active).not.toBeNull())
    await act(() => result.current.switcher.newCanvas())
    await waitFor(() => expect(result.current.active?.id).toBe(canvasId(2)))

    const options = toast.plain.mock.calls[0][1] as ToastOptions
    await act(async () => options.action?.onClick())

    await waitFor(() => expect(result.current.active?.id).toBe(canvasId(1)))
    expect(result.current.active?.items).toHaveLength(2)
    expect(server.canvases.map((c) => c.n)).toEqual([1])
  })

  it('reports a conflict from another tab and shows the server canvas instead', async () => {
    const server = newServer([
      { n: 1, name: 'This tab', members: [1] },
      { n: 2, name: 'Other tab', members: [2] },
    ])
    const { result, onCleared } = setup(server)
    await waitFor(() => expect(result.current.active?.id).toBe(canvasId(1)))
    // Another tab made canvas 2 the active one.
    server.activeN = 2

    await act(() => result.current.switcher.newCanvas())

    expect(toast.error).toHaveBeenCalledWith(
      'This canvas was changed in another tab. Showing the current one.'
    )
    expect(onCleared).not.toHaveBeenCalled()
    await waitFor(() => expect(result.current.active?.id).toBe(canvasId(2)))
    expect(server.canvases).toHaveLength(2)
  })

  it('opens History and explains the limit when there are too many canvases', async () => {
    const server = newServer([{ n: 1, members: [1] }])
    server.failNext = {
      op: 'clear',
      status: 422,
      data: { code: 'IMAGE_CANVAS_LIMIT' },
    }
    const { result, onCleared } = setup(server)
    await waitFor(() => expect(result.current.active).not.toBeNull())

    await act(() => result.current.switcher.newCanvas())

    expect(result.current.switcher.historyOpen).toBe(true)
    expect(toast.error).toHaveBeenCalledWith(
      'You have reached the limit of 200 canvases. Delete one in History to start a new one.'
    )
    expect(onCleared).not.toHaveBeenCalled()
  })

  it('offers a retry after another failure and keeps the canvas', async () => {
    const server = newServer([{ n: 1, members: [1] }])
    server.failNext = {
      op: 'clear',
      status: 500,
      data: { code: 'IMAGE_INTERNAL' },
    }
    const { result } = setup(server)
    await waitFor(() => expect(result.current.active).not.toBeNull())

    await act(() => result.current.switcher.newCanvas())

    const [message, options] = toast.error.mock.calls[0] as [
      string,
      ToastOptions,
    ]
    expect(message).toBe("Couldn't start a new canvas.")
    expect(result.current.active?.id).toBe(canvasId(1))

    await act(async () => options.action?.onClick())
    await waitFor(() => expect(result.current.active?.id).toBe(canvasId(2)))
  })
})

describe('opening a canvas from History', () => {
  it('closes the panel, announces the canvas and asks for focus on it', async () => {
    const server = newServer([
      { n: 1, name: 'Current', members: [1] },
      { n: 2, name: 'Beach', members: [2] },
    ])
    const { result, flush } = setup(server)
    await waitFor(() => expect(result.current.active?.id).toBe(canvasId(1)))
    act(() => result.current.switcher.setHistoryOpen(true))
    expect(result.current.switcher.historyOpen).toBe(true)

    await act(() => result.current.switcher.openCanvas(canvasId(2)))

    expect(flush).toHaveBeenCalled()
    expect(result.current.switcher.historyOpen).toBe(false)
    expect(result.current.switcher.announcement).toBe('Opened canvas "Beach".')
    expect(result.current.switcher.focusTick).toBe(1)
    await waitFor(() => expect(result.current.active?.id).toBe(canvasId(2)))
  })

  it('only closes the panel when the canvas is already the one on screen', async () => {
    const server = newServer([{ n: 1, name: 'Current', members: [1] }])
    const { result } = setup(server)
    await waitFor(() => expect(result.current.active).not.toBeNull())
    act(() => result.current.switcher.setHistoryOpen(true))

    await act(() => result.current.switcher.openCanvas(canvasId(1)))

    expect(result.current.switcher.historyOpen).toBe(false)
    expect(server.calls.some((c) => c.url.endsWith('/activate'))).toBe(false)
  })

  it('says so when the canvas was deleted meanwhile and keeps the current one', async () => {
    const server = newServer([{ n: 1, members: [1] }])
    const { result } = setup(server)
    await waitFor(() => expect(result.current.active).not.toBeNull())

    await act(() => result.current.switcher.openCanvas(canvasId(9)))

    expect(toast.error).toHaveBeenCalledWith('That canvas no longer exists.')
    expect(result.current.active?.id).toBe(canvasId(1))
  })

  it('records opening History once, not on every render', async () => {
    const server = newServer([{ n: 1 }])
    const { result } = setup(server)
    await waitFor(() => expect(result.current.active).not.toBeNull())

    act(() => result.current.switcher.setHistoryOpen(true))
    act(() => result.current.switcher.setHistoryOpen(true))
    act(() => result.current.switcher.setHistoryOpen(false))

    expect(
      trackFeature.mock.calls.filter(([e]) => e === 'images.history_opened')
    ).toHaveLength(1)
  })
})

describe('another tab changes the canvas', () => {
  const comeBack = () =>
    act(async () => {
      document.dispatchEvent(new Event('visibilitychange'))
      await Promise.resolve()
    })

  it('shows a notice instead of switching on its own, and Switch adopts the canvas', async () => {
    const server = newServer([
      { n: 1, name: 'This tab', members: [1] },
      { n: 2, name: 'Other tab', members: [2] },
    ])
    const { result } = setup(server)
    await waitFor(() => expect(result.current.active?.id).toBe(canvasId(1)))
    server.activeN = 2

    await comeBack()
    await waitFor(() =>
      expect(result.current.switcher.moved?.id).toBe(canvasId(2))
    )
    expect(result.current.active?.id).toBe(canvasId(1))

    await act(() => result.current.switcher.switchToMoved())
    await waitFor(() => expect(result.current.active?.id).toBe(canvasId(2)))
    expect(result.current.switcher.moved).toBeNull()
  })

  it('shows nothing when the tab already has the active canvas', async () => {
    const server = newServer([{ n: 1, members: [1] }])
    const { result } = setup(server)
    await waitFor(() => expect(result.current.active).not.toBeNull())

    await comeBack()
    await waitFor(() =>
      expect(
        server.calls.filter((c) => c.url.endsWith('/active')).length
      ).toBeGreaterThan(1)
    )
    expect(result.current.switcher.moved).toBeNull()
  })

  it('stays quiet about a canvas the viewer dismissed, until a different one appears', async () => {
    const server = newServer([
      { n: 1, members: [1] },
      { n: 2, members: [2] },
      { n: 3, members: [3] },
    ])
    const { result } = setup(server)
    await waitFor(() => expect(result.current.active?.id).toBe(canvasId(1)))
    server.activeN = 2
    await comeBack()
    await waitFor(() =>
      expect(result.current.switcher.moved?.id).toBe(canvasId(2))
    )

    act(() => result.current.switcher.dismissMoved())
    expect(result.current.switcher.moved).toBeNull()
    await comeBack()
    await waitFor(() =>
      expect(
        server.calls.filter((c) => c.url.endsWith('/active')).length
      ).toBeGreaterThan(2)
    )
    expect(result.current.switcher.moved).toBeNull()

    server.activeN = 3
    await comeBack()
    await waitFor(() =>
      expect(result.current.switcher.moved?.id).toBe(canvasId(3))
    )
  })

  it('does not ask the server while the tab is hidden', async () => {
    const server = newServer([{ n: 1, members: [1] }])
    const { result } = setup(server)
    await waitFor(() => expect(result.current.active).not.toBeNull())
    const before = server.calls.filter((c) => c.url.endsWith('/active')).length

    visibility = 'hidden'
    await comeBack()

    expect(server.calls.filter((c) => c.url.endsWith('/active')).length).toBe(
      before
    )
  })
})
