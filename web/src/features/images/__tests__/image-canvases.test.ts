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
import { describe, expect, it } from 'vitest'

import {
  CANVAS_COORD_MAX,
  CANVAS_ITEMS_MAX,
  CANVAS_NAME_MAX,
  CANVAS_QUERY_MAX,
  IMAGE_CANVASES_MAX,
  IMAGE_CANVASES_NEAR,
} from '../constants'
import {
  addItems,
  applyPositions,
  canvasLimitState,
  canvasMembersFor,
  normalizeCanvasQuery,
  offCanvasSources,
  positionsOf,
  removeItem,
  removeItems,
  resetPositions,
  roundCoord,
  summaryOf,
  validateCanvasName,
  type ImageCanvas,
} from '../lib/image-canvases'
import { must } from './test-utils'

const cid = (n = 1) => `cnv_${String(n).padStart(20, 'a')}`
const iid = (n: number) => `img_${String(n).padStart(20, 'b')}`
const T0 = '2026-12-01T10:00:00.000Z'
const T1 = '2026-12-01T11:00:00.000Z'
const T2 = '2026-12-01T12:00:00.000Z'

const summaryJson = (over: Record<string, unknown> = {}) => ({
  id: cid(),
  name: 'Mine',
  itemCount: 0,
  coverImageId: null,
  createdAt: T0,
  updatedAt: T0,
  lastOpenedAt: T0,
  version: 1,
  ...over,
})

const canvas = (ids: number[] = []): ImageCanvas => ({
  ...(summaryJson() as Omit<ImageCanvas, 'items'>),
  items: ids.map((n) => ({ imageId: iid(n), x: null, y: null, addedAt: T0 })),
  itemCount: ids.length,
  coverImageId: ids.length ? iid(must(ids.at(-1))) : null,
})

describe('validateCanvasName', () => {
  it('trims, NFC-normalizes and maps empty to null', () => {
    expect(validateCanvasName('  Hello  ')).toEqual({ ok: true, name: 'Hello' })
    expect(validateCanvasName('')).toEqual({ ok: true, name: null })
    expect(validateCanvasName(' \t　 ')).toEqual({ ok: true, name: null })
    expect(validateCanvasName('é')).toEqual({ ok: true, name: 'é' })
  })

  it('counts code points: 60 pass, 61 fail (emoji count once)', () => {
    expect(validateCanvasName('a'.repeat(CANVAS_NAME_MAX)).ok).toBe(true)
    expect(validateCanvasName('a'.repeat(CANVAS_NAME_MAX + 1))).toEqual({
      ok: false,
      code: 'too_long',
    })
    expect(validateCanvasName('😀'.repeat(CANVAS_NAME_MAX)).ok).toBe(true)
    expect(validateCanvasName('😀'.repeat(CANVAS_NAME_MAX + 1)).ok).toBe(false)
  })

  it('rejects control and bidi characters', () => {
    for (const bad of [
      'a\u0000b',
      'a\nb',
      'a\u007fb',
      'a\u0085b',
      'a‮b',
      'a⁦b',
      'a‏b',
    ]) {
      expect(validateCanvasName(bad)).toEqual({
        ok: false,
        code: 'invalid_chars',
      })
    }
    expect(validateCanvasName('<b>ok</b>').ok).toBe(true)
  })
})

describe('roundCoord', () => {
  it('rounds, clamps and zeroes non-finite', () => {
    expect(roundCoord(1.5)).toBe(2)
    expect(roundCoord(1e9)).toBe(CANVAS_COORD_MAX)
    expect(roundCoord(-1e9)).toBe(-CANVAS_COORD_MAX)
    expect(roundCoord(Number.NaN)).toBe(0)
    expect(roundCoord(Infinity)).toBe(0)
  })
})

describe('addItems', () => {
  it('adds new valid ids, skips duplicates and invalid ones, updates cover and updatedAt', () => {
    const next = addItems(
      canvas([1]),
      [iid(1), iid(2), 'bad', iid(3), iid(2)],
      T1
    )
    expect(next.items.map((i) => i.imageId)).toEqual([iid(1), iid(2), iid(3)])
    expect(next.itemCount).toBe(3)
    expect(next.coverImageId).toBe(iid(3))
    expect(next.updatedAt).toBe(T1)
    expect(next.items[1]).toMatchObject({ x: null, y: null, addedAt: T1 })
  })
  it('returns the same object when nothing changes', () => {
    const c = canvas([1])
    expect(addItems(c, [iid(1), 'bad'], T1)).toBe(c)
  })
  it('applies given positions (rounded)', () => {
    const next = addItems(canvas(), [iid(1), iid(2)], T1, {
      [iid(1)]: [1.4, -2.6],
    })
    expect(next.items[0]).toMatchObject({ x: 1, y: -3 })
    expect(next.items[1]).toMatchObject({ x: null, y: null })
  })
  it('stops at the member limit', () => {
    const full = canvas(Array.from({ length: CANVAS_ITEMS_MAX }, (_, n) => n))
    expect(addItems(full, [iid(5000)], T1)).toBe(full)
    const almost = canvas(
      Array.from({ length: CANVAS_ITEMS_MAX - 1 }, (_, n) => n)
    )
    expect(addItems(almost, [iid(5000), iid(5001)], T1).itemCount).toBe(
      CANVAS_ITEMS_MAX
    )
  })
})

describe('removeItem / removeItems', () => {
  it('removes and recomputes the cover', () => {
    const c = addItems(canvas([1]), [iid(2)], T1)
    const next = removeItem(c, iid(2), T2)
    expect(next.items.map((i) => i.imageId)).toEqual([iid(1)])
    expect(next.coverImageId).toBe(iid(1))
    expect(next.updatedAt).toBe(T2)
    expect(removeItem(next, iid(9), T2)).toBe(next)
    expect(removeItem(next, iid(1), T2).coverImageId).toBeNull()
  })
  it('removes several at once', () => {
    const c = canvas([1, 2, 3])
    expect(
      removeItems(c, [iid(1), iid(3), iid(9)], T1).items.map((i) => i.imageId)
    ).toEqual([iid(2)])
    expect(removeItems(c, [iid(9)], T1)).toBe(c)
  })
})

describe('positions', () => {
  it('applyPositions rounds, ignores non-members and treats half patches as reset', () => {
    const c = canvas([1, 2])
    const next = applyPositions(c, [
      { imageId: iid(1), x: 10.4, y: 20.6 },
      { imageId: iid(9), x: 1, y: 1 },
    ])
    expect(next.items[0]).toMatchObject({ x: 10, y: 21 })
    expect(next.items[1]).toMatchObject({ x: null, y: null })
    const half = applyPositions(next, [{ imageId: iid(1), x: 5, y: null }])
    expect(half.items[0]).toMatchObject({ x: null, y: null })
  })
  it('applyPositions returns the same object when nothing changes', () => {
    const c = canvas([1])
    expect(applyPositions(c, [])).toBe(c)
    expect(applyPositions(c, [{ imageId: iid(1), x: null, y: null }])).toBe(c)
  })
  it('applyPositions clamps out-of-range coordinates; the last patch wins', () => {
    const next = applyPositions(canvas([1]), [
      { imageId: iid(1), x: 1, y: 1 },
      { imageId: iid(1), x: 1e9, y: -1e9 },
    ])
    expect(next.items[0]).toMatchObject({
      x: CANVAS_COORD_MAX,
      y: -CANVAS_COORD_MAX,
    })
  })
  it('resetPositions and positionsOf', () => {
    const c = applyPositions(canvas([1, 2]), [{ imageId: iid(2), x: 3, y: 4 }])
    expect(positionsOf(c)).toEqual({ [iid(2)]: [3, 4] })
    const r = resetPositions(c)
    expect(positionsOf(r)).toEqual({})
    expect(resetPositions(r)).toBe(r)
  })
  it('summaryOf drops the items', () => {
    expect(summaryOf(canvas([1]))).not.toHaveProperty('items')
  })
})

describe('membership helpers', () => {
  it('canvasMembersFor keeps member order and reports missing ids', () => {
    const c = canvas([3, 1, 2])
    const loaded = [
      { id: iid(1) },
      { id: iid(2) },
      { id: iid(7) },
      { id: iid(1) },
    ]
    const out = canvasMembersFor(c, loaded)
    expect(out.images.map((i) => i.id)).toEqual([iid(1), iid(2)])
    expect(out.missingIds).toEqual([iid(3)])
  })
  it('offCanvasSources lists sources that are not members', () => {
    expect(
      offCanvasSources(
        { id: 'x', sourceImageIds: [iid(1), iid(2)] },
        new Set([iid(1)])
      )
    ).toEqual([iid(2)])
  })
})

describe('canvasLimitState / normalizeCanvasQuery', () => {
  it('thresholds', () => {
    expect(canvasLimitState(0)).toBe('ok')
    expect(canvasLimitState(IMAGE_CANVASES_NEAR - 1)).toBe('ok')
    expect(canvasLimitState(IMAGE_CANVASES_NEAR)).toBe('near')
    expect(canvasLimitState(IMAGE_CANVASES_MAX - 1)).toBe('near')
    expect(canvasLimitState(IMAGE_CANVASES_MAX)).toBe('full')
    expect(canvasLimitState(IMAGE_CANVASES_MAX + 5)).toBe('full')
  })
  it('trims and cuts the query by code points', () => {
    expect(normalizeCanvasQuery('  abc  ')).toBe('abc')
    expect([...normalizeCanvasQuery('😀'.repeat(100))]).toHaveLength(
      CANVAS_QUERY_MAX
    )
    expect(normalizeCanvasQuery('   ')).toBe('')
  })
})
