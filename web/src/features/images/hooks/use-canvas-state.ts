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
import { useQueryClient } from '@tanstack/react-query'
import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { useTranslation } from 'react-i18next'
import { toast } from 'sonner'

import { addCanvasItems, removeCanvasItem, saveCanvasPositions } from '../api'
import { CANVAS_ADD_MAX } from '../constants'
import {
  dropOverrides,
  movedItems,
  overlayPositions,
  patchesOfMoves,
  settleOverrides,
  type PositionOverride,
  type PositionOverrides,
} from '../lib/canvas-view'
import { imageErrorCode } from '../lib/errors'
import { isImageRef } from '../lib/ids'
import {
  addItems,
  applyPositions,
  positionsOf,
  removeItem,
  removeItems,
  resetPositions,
  roundCoord,
  type CanvasItem,
  type ImageCanvas,
} from '../lib/image-canvases'
import { chunkIds } from '../lib/image-gallery'
import { imageKeys } from './query-keys'
import { useActiveCanvas } from './use-canvases'

export type CanvasStatus = 'idle' | 'loading' | 'ready' | 'error'

/** Result of adding images; `full` = the canvas has no room left (`IMAGE_CANVAS_FULL`). */
export type AddOutcome = { ok: true } | { ok: false; full: boolean }

export type CanvasMembers = {
  /** Member image refs in member order. */
  ids: string[]
  set: ReadonlySet<string>
  /** Changes exactly when the member set or its order does. */
  key: string
}

/** Unsaved moves are saved in one batch this long after the last one. */
export const POSITION_SAVE_DELAY_MS = 500
const NO_OVERRIDES: PositionOverrides = new Map()
const EMPTY_ITEMS: CanvasItem[] = []
const EMPTY_POSITIONS: Record<string, [number, number]> = {}

/**
 * The signed-in viewer's active canvas and every write to it. The canvas lives in the React Query
 * cache (`imageKeys.activeCanvas()`), so optimistic edits are plain cache writes that are rolled
 * back when the request fails:
 *
 * - `addToCanvas` / `removeFromCanvas` / `removeMembers` change the members;
 * - `setPosition` collects dragged positions as overrides on top of the saved ones and saves them in
 *   one batch 500 ms after the last move (flushed on `pagehide`, unmount and before the canvas
 *   changes); a failed batch just drops its overrides, so the nodes jump back, with a toast;
 * - `tidy` is "Tidy up" (`reset: true`).
 *
 * Signed-out visitors (`enabled` false) make no request. Refs and positions only: nothing here
 * touches prompts, the URL or browser storage.
 */
export function useCanvasState(args: { enabled: boolean }) {
  const { t } = useTranslation()
  const client = useQueryClient()
  const query = useActiveCanvas(args.enabled)
  const canvas = args.enabled ? (query.data ?? null) : null
  const canvasId = canvas?.id ?? null

  const [overrides, setOverrides] = useState<PositionOverrides>(NO_OVERRIDES)
  const pending = useRef(new Map<string, PositionOverride>())
  const batchCanvas = useRef<string | null>(null)
  const timer = useRef<number | null>(null)
  const alive = useRef(true)

  /** The freshest copy of the active canvas (cache reads are synchronous). */
  const current = useCallback(
    () => client.getQueryData<ImageCanvas>(imageKeys.activeCanvas()) ?? null,
    [client]
  )
  /** Applies `edit` to the active canvas while it is still `id` (the same object = no change). */
  const patch = useCallback(
    (id: string, edit: (c: ImageCanvas) => ImageCanvas) => {
      const cur = current()
      if (!cur || cur.id !== id) return
      const next = edit(cur)
      if (next === cur) return
      client.setQueryData(imageKeys.activeCanvas(), next)
      client.setQueryData(imageKeys.canvas(id), next)
    },
    [client, current]
  )
  const refresh = useCallback(
    () => client.invalidateQueries({ queryKey: imageKeys.canvases() }),
    [client]
  )

  // -------------------------------------------------------------------------- position batches

  const layoutFailed = useCallback(() => {
    if (alive.current) {
      toast.error(t("Couldn't save the layout. Your last move was undone."))
    }
  }, [t])

  const flush = useCallback(async () => {
    if (timer.current !== null) {
      window.clearTimeout(timer.current)
      timer.current = null
    }
    const id = batchCanvas.current
    const batch = new Map(pending.current)
    pending.current = new Map()
    if (id === null || batch.size === 0) return
    const patches = patchesOfMoves(batch)
    try {
      await saveCanvasPositions(id, patches)
      patch(id, (c) => applyPositions(c, patches))
    } catch {
      layoutFailed()
    }
    if (alive.current) setOverrides((cur) => settleOverrides(cur, batch))
  }, [patch, layoutFailed])

  const flushRef = useRef(flush)
  useEffect(() => {
    flushRef.current = flush
  }, [flush])

  useEffect(() => {
    alive.current = true
    const onHide = () => void flushRef.current()
    window.addEventListener('pagehide', onHide)
    return () => {
      alive.current = false
      window.removeEventListener('pagehide', onHide)
      void flushRef.current()
    }
  }, [])

  // Moves of another canvas are saved before this one's are collected.
  useEffect(() => {
    if (batchCanvas.current !== null && batchCanvas.current !== canvasId) {
      void flushRef.current()
    }
  }, [canvasId])

  const setPosition = useCallback(
    (imageId: string, x: number, y: number) => {
      const cur = current()
      if (!cur || !cur.items.some((item) => item.imageId === imageId)) return
      if (batchCanvas.current !== null && batchCanvas.current !== cur.id) {
        void flush()
      }
      batchCanvas.current = cur.id
      const move: PositionOverride = [roundCoord(x), roundCoord(y)]
      pending.current.set(imageId, move)
      setOverrides((o) => new Map(o).set(imageId, move))
      if (timer.current !== null) window.clearTimeout(timer.current)
      timer.current = window.setTimeout(
        () => void flushRef.current(),
        POSITION_SAVE_DELAY_MS
      )
    },
    [current, flush]
  )

  /** "Tidy up": every node back to its automatic place (one `reset: true` request). */
  const tidy = useCallback(async () => {
    await flush()
    const cur = current()
    if (!cur) return
    const moved = movedItems(cur.items)
    if (moved.length === 0) return
    const batch = new Map<string, PositionOverride>(
      moved.map((item) => [item.imageId, null])
    )
    setOverrides((o) => new Map([...o, ...batch]))
    try {
      await saveCanvasPositions(cur.id, [], { reset: true })
      patch(cur.id, resetPositions)
    } catch {
      layoutFailed()
    }
    if (alive.current) setOverrides((o) => settleOverrides(o, batch))
  }, [flush, current, patch, layoutFailed])

  /** Forgets unsaved moves of images that left the canvas. */
  const dropMoves = useCallback((ids: readonly string[]) => {
    for (const id of ids) pending.current.delete(id)
    setOverrides((o) => dropOverrides(o, ids))
  }, [])

  // ----------------------------------------------------------------------- membership

  /**
   * Adds images to `id` (16 per request). On the active canvas they appear at once and are taken
   * off again when a request fails. `positions` (ref to [x, y]) are saved after the add, to put a
   * removed node back where it was.
   */
  const addToCanvas = useCallback(
    async (
      id: string,
      refs: readonly string[],
      positions: Readonly<Record<string, readonly [number, number]>> = {}
    ): Promise<AddOutcome> => {
      const ids = [...new Set(refs)].filter(isImageRef)
      if (ids.length === 0) return { ok: true }
      const cur = current()
      let optimistic: string[] = []
      if (cur?.id === id) {
        const had = new Set(cur.items.map((item) => item.imageId))
        const next = addItems(cur, ids, new Date().toISOString(), positions)
        const have = new Set(next.items.map((item) => item.imageId))
        optimistic = ids.filter((ref) => !had.has(ref) && have.has(ref))
        patch(id, () => next)
      }
      const confirmed = new Set<string>()
      for (const part of chunkIds(ids, CANVAS_ADD_MAX)) {
        try {
          await addCanvasItems(id, part)
        } catch (error) {
          const undo = optimistic.filter((ref) => !confirmed.has(ref))
          if (undo.length > 0) {
            patch(id, (c) => removeItems(c, undo, new Date().toISOString()))
          }
          return {
            ok: false,
            full: imageErrorCode(error) === 'IMAGE_CANVAS_FULL',
          }
        }
        for (const ref of part) confirmed.add(ref)
      }
      const placed = Object.entries(positions).filter(([ref]) =>
        confirmed.has(ref)
      )
      if (placed.length > 0) {
        const patches = placed.map(([imageId, p]) => ({
          imageId,
          x: roundCoord(p[0]),
          y: roundCoord(p[1]),
        }))
        try {
          await saveCanvasPositions(id, patches)
        } catch {
          /* the node is back on the canvas; it only sits at its automatic place */
        }
      }
      void refresh()
      return { ok: true }
    },
    [current, patch, refresh]
  )

  /** Takes an image off the active canvas (not a delete). Resolves with what it removed, for Undo. */
  const removeFromCanvas = useCallback(
    async (
      imageId: string
    ): Promise<{ ok: true; item: CanvasItem } | { ok: false }> => {
      const cur = current()
      const item = cur?.items.find((i) => i.imageId === imageId)
      if (!cur || !item) return { ok: false }
      dropMoves([imageId])
      patch(cur.id, (c) => removeItem(c, imageId, new Date().toISOString()))
      try {
        await removeCanvasItem(cur.id, imageId)
      } catch {
        const at =
          item.x !== null && item.y !== null
            ? { [imageId]: [item.x, item.y] as const }
            : {}
        patch(cur.id, (c) => addItems(c, [imageId], item.addedAt, at))
        return { ok: false }
      }
      void refresh()
      return { ok: true, item }
    },
    [current, patch, dropMoves, refresh]
  )

  /** Drops images that were deleted from the library (the server removes its canvas rows). */
  const removeMembers = useCallback(
    (ids: readonly string[]) => {
      dropMoves(ids)
      const cur = current()
      if (cur) {
        patch(cur.id, (c) => removeItems(c, ids, new Date().toISOString()))
      }
    },
    [current, patch, dropMoves]
  )

  // -------------------------------------------------------------------------- derived views

  const items = canvas?.items ?? EMPTY_ITEMS
  const membersKey = useMemo(
    () => items.map((i) => i.imageId).join(','),
    [items]
  )
  const members = useMemo<CanvasMembers>(() => {
    const ids = membersKey === '' ? [] : membersKey.split(',')
    return { ids, set: new Set(ids), key: membersKey }
  }, [membersKey])
  const positions = useMemo(() => {
    const saved =
      canvas === null || canvas.items.length === 0
        ? EMPTY_POSITIONS
        : positionsOf(canvas)
    return overlayPositions(saved, overrides)
  }, [canvas, overrides])

  let status: CanvasStatus = 'ready'
  if (!args.enabled) status = 'idle'
  else if (canvas === null) status = query.isError ? 'error' : 'loading'

  return {
    status,
    canvas,
    members,
    positions,
    /** How many nodes sit at a position the user chose. */
    movedCount: Object.keys(positions).length,
    retry: () => void query.refetch(),
    setPosition,
    tidy,
    addToCanvas,
    removeFromCanvas,
    removeMembers,
    flush,
  }
}

export type CanvasState = ReturnType<typeof useCanvasState>
