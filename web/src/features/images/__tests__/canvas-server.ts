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
import { AxiosError } from 'axios'
import { vi } from 'vitest'

import { api } from '@/lib/api'

/**
 * A small in-memory stand-in for the canvas endpoints (`/api/images/canvases*`), enough to drive
 * Clear canvas, History, rename and delete through the real client code. It keeps the rules the
 * server enforces: one active canvas, an empty active canvas is never kept when another one is
 * opened, versions on rename, `previous_canvas_id` on clear.
 */

export const canvasId = (n: number) => `cnv_${String(n).padStart(20, 'a')}`
export const imageId = (n: number) => `img_${String(n).padStart(20, 'a')}`

export type FakeCanvas = {
  n: number
  name: string | null
  members: number[]
  version: number
  /** Seconds. */
  updatedAt: number
}

export type FakeServer = {
  canvases: FakeCanvas[]
  activeN: number
  /** Number of canvases the list reports (defaults to the real count). */
  totalOverride?: number
  failNext: { op: string; status: number; data: Record<string, unknown> } | null
  calls: { method: string; url: string; body?: unknown }[]
  nextN: number
}

export function newServer(canvases: Partial<FakeCanvas>[] = [{}]): FakeServer {
  const made = canvases.map((c, i) => ({
    n: c.n ?? i + 1,
    name: c.name ?? null,
    members: c.members ?? [],
    version: c.version ?? 1,
    updatedAt: c.updatedAt ?? 1_780_000_000 - i * 100,
  }))
  return {
    canvases: made,
    activeN: made[0]?.n ?? 1,
    failNext: null,
    calls: [],
    nextN: Math.max(0, ...made.map((c) => c.n)) + 1,
  }
}

export function failure(
  status: number,
  code: string,
  extra: Record<string, unknown> = {}
) {
  const error = new AxiosError('failed')
  error.response = {
    status,
    data: { success: false, message: 'x', code, ...extra },
    statusText: '',
    headers: {},
    config: {} as never,
  }
  return error
}

const ok = (data: unknown) => ({ data: { success: true, data } })

export const wireSummary = (c: FakeCanvas) => ({
  id: canvasId(c.n),
  name: c.name,
  item_count: c.members.length,
  cover_image_ref: c.members.length > 0 ? imageId(c.members.at(-1) ?? 0) : null,
  created_at: 1_780_000_000,
  updated_at: c.updatedAt,
  last_opened_at: c.updatedAt,
  version: c.version,
})

const wireCanvas = (c: FakeCanvas) => ({
  ...wireSummary(c),
  items: c.members.map((m) => ({
    image_ref: imageId(m),
    x: null,
    y: null,
    added_at: 1_780_000_000 + m,
  })),
})

function find(server: FakeServer, url: string): FakeCanvas {
  const id = /canvases\/(cnv_[a-z0-9]{20})/.exec(url)?.[1] ?? ''
  const hit = server.canvases.find((c) => canvasId(c.n) === id)
  if (!hit) throw failure(404, 'IMAGE_NOT_FOUND')
  return hit
}

function takeFailure(server: FakeServer, op: string) {
  const next = server.failNext
  if (next?.op !== op) return
  server.failNext = null
  throw failure(next.status, String(next.data.code), next.data)
}

/** Drops the active canvas when it is empty and another one is about to become active. */
function activate(server: FakeServer, n: number) {
  const previous = server.canvases.find((c) => c.n === server.activeN)
  if (previous && previous.n !== n && previous.members.length === 0) {
    server.canvases = server.canvases.filter((c) => c.n !== previous.n)
  }
  server.activeN = n
}

export function installCanvasServer(server: FakeServer) {
  const get = vi
    .spyOn(api, 'get')
    .mockImplementation(async (url: string, config) => {
      server.calls.push({ method: 'GET', url })
      if (url === '/api/images/canvases/active') {
        takeFailure(server, 'active')
        const active = server.canvases.find((c) => c.n === server.activeN)
        if (!active) throw failure(500, 'IMAGE_INTERNAL')
        return ok({ canvas: wireCanvas(active) })
      }
      if (url === '/api/images/canvases') {
        takeFailure(server, 'list')
        const params = (config?.params ?? {}) as Record<string, unknown>
        const q = String(params.q ?? '').toLowerCase()
        const limit = Number(params.limit ?? 20)
        const offset = Number(params.cursor ?? 0)
        const matches = server.canvases
          .filter((c) =>
            (c.name ?? 'untitled canvas').toLowerCase().includes(q)
          )
          .sort((a, b) => b.updatedAt - a.updatedAt)
        const page = matches.slice(offset, offset + limit)
        return ok({
          items: page.map(wireSummary),
          next_cursor:
            offset + limit < matches.length ? String(offset + limit) : null,
          active_canvas_id: canvasId(server.activeN),
          total: server.totalOverride ?? server.canvases.length,
        })
      }
      if (url.startsWith('/api/images/canvases/')) {
        return ok({ canvas: wireCanvas(find(server, url)) })
      }
      if (url === '/api/images') {
        return ok({ items: [], next_cursor: null, total: 0 })
      }
      return ok(null)
    })

  const post = vi
    .spyOn(api, 'post')
    .mockImplementation(async (url: string, body) => {
      server.calls.push({ method: 'POST', url, body })
      if (url === '/api/images/canvases') {
        takeFailure(server, 'clear')
        const previous = (body as { previous_canvas_id?: string })
          .previous_canvas_id
        if (previous !== canvasId(server.activeN)) {
          const current = server.canvases.find((c) => c.n === server.activeN)
          throw failure(409, 'IMAGE_CONFLICT', {
            current: current ? wireSummary(current) : null,
          })
        }
        const active = server.canvases.find((c) => c.n === server.activeN)
        if (active && active.members.length === 0) {
          return ok({ canvas: wireCanvas(active), reused: true })
        }
        const fresh: FakeCanvas = {
          n: server.nextN++,
          name: null,
          members: [],
          version: 1,
          updatedAt: 1_780_000_500,
        }
        server.canvases.push(fresh)
        server.activeN = fresh.n
        return ok({ canvas: wireCanvas(fresh), reused: false })
      }
      if (url.endsWith('/activate')) {
        takeFailure(server, 'activate')
        const target = find(server, url)
        activate(server, target.n)
        return ok({ canvas: wireCanvas(target) })
      }
      return ok({ items: [] })
    })

  const patch = vi
    .spyOn(api, 'patch')
    .mockImplementation(async (url: string, body) => {
      server.calls.push({ method: 'PATCH', url, body })
      takeFailure(server, 'rename')
      const target = find(server, url)
      const input = body as { name: string | null; version: number }
      if (input.version !== target.version) {
        throw failure(409, 'IMAGE_CONFLICT', { current: wireSummary(target) })
      }
      target.name = input.name
      target.version += 1
      return ok({ canvas: wireSummary(target) })
    })

  const del = vi
    .spyOn(api, 'delete')
    .mockImplementation(async (url: string) => {
      server.calls.push({ method: 'DELETE', url })
      takeFailure(server, 'delete')
      const target = find(server, url)
      server.canvases = server.canvases.filter((c) => c.n !== target.n)
      if (server.activeN === target.n) {
        const next = [...server.canvases].sort(
          (a, b) => b.updatedAt - a.updatedAt
        )[0]
        if (next) {
          server.activeN = next.n
        } else {
          const fresh: FakeCanvas = {
            n: server.nextN++,
            name: null,
            members: [],
            version: 1,
            updatedAt: 1_780_000_600,
          }
          server.canvases.push(fresh)
          server.activeN = fresh.n
        }
      }
      return ok({ active_canvas_id: canvasId(server.activeN) })
    })

  const put = vi
    .spyOn(api, 'put')
    .mockImplementation(async (url: string, body) => {
      server.calls.push({ method: 'PUT', url, body })
      return ok({})
    })

  return { get, post, patch, del, put }
}
