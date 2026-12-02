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
  CANVAS_COORD_MAX,
  CANVAS_ITEMS_MAX,
  CANVAS_NAME_MAX,
  CANVAS_QUERY_MAX,
  IMAGE_CANVASES_MAX,
  IMAGE_CANVASES_NEAR,
} from '../constants'
import { isImageRef } from './ids'

/**
 * Image canvases: a canvas is a named view
 * over a set of images (member refs + optional positions). Images, prompts and links do not belong
 * to a canvas. Every signed-in user has exactly one *active* canvas; "Clear canvas" starts a new,
 * empty one and the old one stays in the history list. Pure and DOM-free; responses are parsed by
 * `schemas.ts`.
 */

// ------------------------------------------------------------------------------------- types

export type CanvasSummary = {
  id: string
  /** `null` = untitled (shown as "Untitled canvas"). */
  name: string | null
  itemCount: number
  /** The most recently added member, or `null` for an empty canvas. */
  coverImageId: string | null
  /** ISO UTC. */
  createdAt: string
  /** Changes when members or the name change (not when nodes are dragged or the canvas is opened). */
  updatedAt: string
  lastOpenedAt: string
  /** Optimistic concurrency for renames. */
  version: number
}

export type CanvasItem = {
  imageId: string
  /** Both `null` = automatic layout. Integers within ±`CANVAS_COORD_MAX`. */
  x: number | null
  y: number | null
  /** ISO UTC. */
  addedAt: string
}

/** A canvas with its members, ordered by `addedAt` ascending. */
export type ImageCanvas = CanvasSummary & { items: CanvasItem[] }

/** `POST …` (Clear canvas): `reused` = the active canvas was already empty and is returned as is. */
export type NewCanvas = { canvas: ImageCanvas; reused: boolean }

export type CanvasList = {
  /** Newest `updatedAt` first; the active canvas is always first on the first page. */
  items: CanvasSummary[]
  /** Opaque; the client never parses it. */
  nextCursor: string | null
  activeCanvasId: string
  /** Every canvas of the user (not only the matches of `q`). */
  total: number
}

export type CanvasListOptions = {
  cursor?: string | null
  limit?: number
  q?: string
}

/** One position change; `x` and `y` both `null` = back to the automatic position. */
export type CanvasPositionPatch = {
  imageId: string
  x: number | null
  y: number | null
}

export type CanvasNameError = 'too_long' | 'invalid_chars'

// -------------------------------------------------------------------------------------- names

// C0/C1 controls, DEL, and the bidirectional embedding / override / isolate controls.
// eslint-disable-next-line no-control-regex
const INVALID_NAME_CHARS = /[\u0000-\u001f\u007f-\u009f‪-‮⁦-⁩‎‏]/

/**
 * The one rule for canvas names (client and server): NFC, trimmed; empty → `null` (untitled);
 * at most `CANVAS_NAME_MAX` code points; no control or bidirectional control characters.
 */
export function validateCanvasName(
  input: string
): { ok: true; name: string | null } | { ok: false; code: CanvasNameError } {
  const name = input.normalize('NFC').trim()
  if (name === '') return { ok: true, name: null }
  if (INVALID_NAME_CHARS.test(name)) return { ok: false, code: 'invalid_chars' }
  if ([...name].length > CANVAS_NAME_MAX) return { ok: false, code: 'too_long' }
  return { ok: true, name }
}

export const canvasDisplayName = (
  name: string | null,
  untitled: string
): string => name ?? untitled

// ------------------------------------------------------------------------------- coordinates

/** Rounds and clamps to ±`CANVAS_COORD_MAX`; non-finite → 0. */
export function roundCoord(n: number): number {
  if (!Number.isFinite(n)) return 0
  return Math.max(-CANVAS_COORD_MAX, Math.min(CANVAS_COORD_MAX, Math.round(n)))
}

/** An integer canvas coordinate within the saved range. */
export const isCanvasCoord = (n: unknown): n is number =>
  typeof n === 'number' &&
  Number.isInteger(n) &&
  Math.abs(n) <= CANVAS_COORD_MAX

// ------------------------------------------------------------------ optimistic local updates

const coverOf = (items: readonly CanvasItem[]): string | null => {
  let best: CanvasItem | null = null
  for (const it of items) {
    if (best === null || it.addedAt >= best.addedAt) best = it
  }
  return best?.imageId ?? null
}

/**
 * Adds members that are not there yet (valid ids only, up to `CANVAS_ITEMS_MAX`), with an automatic
 * position unless `positions` gives one. Returns the same object when nothing changed.
 */
export function addItems(
  canvas: ImageCanvas,
  imageIds: readonly string[],
  nowIso: string,
  positions: Readonly<Record<string, readonly [number, number]>> = {}
): ImageCanvas {
  const have = new Set(canvas.items.map((i) => i.imageId))
  const added: CanvasItem[] = []
  for (const id of imageIds) {
    if (!isImageRef(id) || have.has(id)) continue
    if (canvas.items.length + added.length >= CANVAS_ITEMS_MAX) break
    have.add(id)
    const p = Object.hasOwn(positions, id) ? positions[id] : undefined
    added.push({
      imageId: id,
      x: p ? roundCoord(p[0]) : null,
      y: p ? roundCoord(p[1]) : null,
      addedAt: nowIso,
    })
  }
  if (added.length === 0) return canvas
  const items = [...canvas.items, ...added]
  return {
    ...canvas,
    items,
    itemCount: items.length,
    coverImageId: coverOf(items),
    updatedAt: nowIso,
  }
}

/** Removes one member (same object when it is not there). */
export function removeItem(
  canvas: ImageCanvas,
  imageId: string,
  nowIso: string
): ImageCanvas {
  if (!canvas.items.some((i) => i.imageId === imageId)) return canvas
  const items = canvas.items.filter((i) => i.imageId !== imageId)
  return {
    ...canvas,
    items,
    itemCount: items.length,
    coverImageId: coverOf(items),
    updatedAt: nowIso,
  }
}

/** Removes several members at once (deleted images). */
export function removeItems(
  canvas: ImageCanvas,
  imageIds: readonly string[],
  nowIso: string
): ImageCanvas {
  const gone = new Set(imageIds)
  if (!canvas.items.some((i) => gone.has(i.imageId))) return canvas
  const items = canvas.items.filter((i) => !gone.has(i.imageId))
  return {
    ...canvas,
    items,
    itemCount: items.length,
    coverImageId: coverOf(items),
    updatedAt: nowIso,
  }
}

/** Applies position changes to members (ids that are not members are ignored). */
export function applyPositions(
  canvas: ImageCanvas,
  patches: readonly CanvasPositionPatch[]
): ImageCanvas {
  if (patches.length === 0) return canvas
  const byId = new Map<string, CanvasPositionPatch>()
  for (const p of patches) byId.set(p.imageId, p)
  let changed = false
  const items = canvas.items.map((it) => {
    const p = byId.get(it.imageId)
    if (!p) return it
    const x = p.x === null || p.y === null ? null : roundCoord(p.x)
    const y = p.x === null || p.y === null ? null : roundCoord(p.y)
    if (x === it.x && y === it.y) return it
    changed = true
    return { ...it, x, y }
  })
  return changed ? { ...canvas, items } : canvas
}

/** Every member back to the automatic layout ("Tidy up"). */
export function resetPositions(canvas: ImageCanvas): ImageCanvas {
  if (!canvas.items.some((i) => i.x !== null)) return canvas
  return {
    ...canvas,
    items: canvas.items.map((i) => ({ ...i, x: null, y: null })),
  }
}

/** Saved positions in the shape `effectivePositions` (image-graph.ts) reads. */
export function positionsOf(
  canvas: ImageCanvas
): Record<string, [number, number]> {
  const out: Record<string, [number, number]> = {}
  for (const it of canvas.items) {
    if (it.x !== null && it.y !== null) out[it.imageId] = [it.x, it.y]
  }
  return out
}

/** The summary part of a canvas (for the history list after a local change). */
export function summaryOf(canvas: ImageCanvas): CanvasSummary {
  const {
    id,
    name,
    itemCount,
    coverImageId,
    createdAt,
    updatedAt,
    lastOpenedAt,
    version,
  } = canvas
  return {
    id,
    name,
    itemCount,
    coverImageId,
    createdAt,
    updatedAt,
    lastOpenedAt,
    version,
  }
}

// ------------------------------------------------------------------------------- membership

type LinkedImage = { id: string; sourceImageIds: readonly string[] }

/**
 * The loaded images that are members of `canvas`, in member order, plus the member ids that have no
 * loaded image (deleted or expired; the UI skips them and may mention the count).
 */
export function canvasMembersFor<T extends { id: string }>(
  canvas: Pick<ImageCanvas, 'items'>,
  images: readonly T[]
): { images: T[]; missingIds: string[] } {
  const byId = new Map<string, T>()
  for (const img of images) if (!byId.has(img.id)) byId.set(img.id, img)
  const out: T[] = []
  const missingIds: string[] = []
  for (const it of canvas.items) {
    const img = byId.get(it.imageId)
    if (img) out.push(img)
    else missingIds.push(it.imageId)
  }
  return { images: out, missingIds }
}

/** Sources of `image` that are not on the canvas (shown as "n linked images not on this canvas"). */
export function offCanvasSources(
  image: LinkedImage,
  memberIds: ReadonlySet<string>
): string[] {
  return image.sourceImageIds.filter((s) => !memberIds.has(s))
}

export type CanvasLimitState = 'ok' | 'near' | 'full'

export function canvasLimitState(total: number): CanvasLimitState {
  if (total >= IMAGE_CANVASES_MAX) return 'full'
  return total >= IMAGE_CANVASES_NEAR ? 'near' : 'ok'
}

/** Trims and cuts a search string to `CANVAS_QUERY_MAX` code points. */
export const normalizeCanvasQuery = (q: string): string =>
  [...q.normalize('NFC').trim()].slice(0, CANVAS_QUERY_MAX).join('')
