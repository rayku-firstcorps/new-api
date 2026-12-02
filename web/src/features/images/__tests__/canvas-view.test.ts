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
  dropOverrides,
  jobsForCanvas,
  membersOf,
  nodeKindOf,
  nodeTitle,
  overlayPositions,
  patchesOfMoves,
  sameList,
  settleOverrides,
  withLinkSources,
  type PositionOverride,
} from '../lib/canvas-view'
import type { GeneratedImage, ImageJob } from '../types'

const id = (n: number) => `img_${String(n).padStart(20, 'a')}`
const CANVAS = `cnv_${'a'.repeat(20)}`

function image(n: number, patch: Partial<GeneratedImage> = {}): GeneratedImage {
  return {
    id: id(n),
    jobId: null,
    createdAt: '2026-12-02T10:00:00.000Z',
    model: 'm',
    prompt: `prompt ${n}`,
    kind: 'generate',
    sourceImageIds: [],
    size: '1024x1024',
    quality: 'standard',
    width: 1024,
    height: 1024,
    format: 'png',
    thumbUrl: '',
    url: '',
    bytes: null,
    favorite: false,
    sample: false,
    quota: null,
    requestId: null,
    ...patch,
  }
}

function job(n: number, canvasId: string | null): ImageJob {
  return {
    id: `job_${String(n).padStart(20, 'a')}`,
    createdAt: '2026-12-02T10:00:00.000Z',
    kind: 'generate',
    status: 'running',
    failureReason: null,
    prompt: 'p',
    model: 'm',
    size: '1024x1024',
    quality: 'standard',
    count: 1,
    sourceRef: null,
    canvasId,
    requestId: null,
    quota: null,
    resultRefs: [],
    startedAt: null,
    finishedAt: null,
  }
}

describe('nodeKindOf', () => {
  it.each([
    [{ kind: 'upload', sample: false }, 'upload'],
    [{ kind: 'generate', sample: true }, 'sample'],
    [{ kind: 'edit', sample: false }, 'edited'],
    [{ kind: 'generate', sample: false }, 'generated'],
  ] as const)('classifies %j as %s', (input, expected) => {
    expect(nodeKindOf(input)).toBe(expected)
  })
})

describe('nodeTitle', () => {
  it('uses the fallback for an upload and for an image without a prompt', () => {
    expect(nodeTitle({ kind: 'upload', prompt: 'ignored' }, 'Uploaded')).toBe(
      'Uploaded'
    )
    expect(nodeTitle({ kind: 'generate', prompt: '  ' }, 'Untitled')).toBe(
      'Untitled'
    )
  })

  it('collapses whitespace and cuts a long prompt to a snippet', () => {
    const title = nodeTitle(
      { kind: 'generate', prompt: `a\n  b ${'x'.repeat(200)}` },
      'Untitled'
    )
    expect(title.startsWith('a b x')).toBe(true)
    expect([...title].length).toBeLessThanOrEqual(80)
  })
})

describe('withLinkSources', () => {
  it('keeps the images unchanged while the link map is loading', () => {
    const images = [image(1), image(2, { sourceImageIds: [id(1)] })]
    expect(withLinkSources(images, undefined)).toEqual(images)
  })

  it('takes the sources from the loaded map: an unlinked source does not come back', () => {
    const own = image(2, { sourceImageIds: [id(1)] })
    const [result] = withLinkSources([own], {})
    expect(result?.sourceImageIds).toEqual([])
  })

  it('adds a source that only the map knows and drops a self link', () => {
    const [a, b] = withLinkSources([image(1), image(2)], {
      [id(2)]: [id(1), id(2)],
      [id(1)]: [id(1)],
    })
    expect(a?.sourceImageIds).toEqual([])
    expect(b?.sourceImageIds).toEqual([id(1)])
  })

  it('returns the same object for an image whose sources did not change', () => {
    const own = image(2, { sourceImageIds: [id(1)] })
    const [result] = withLinkSources([own], { [id(2)]: [id(1)] })
    expect(result).toBe(own)
  })
})

describe('jobsForCanvas', () => {
  it('keeps the jobs of this canvas and the ones submitted without a canvas', () => {
    const other = `cnv_${'b'.repeat(20)}`
    const jobs = [job(1, CANVAS), job(2, null), job(3, other)]
    expect(jobsForCanvas(jobs, CANVAS).map((j) => j.id)).toEqual([
      jobs[0]?.id,
      jobs[1]?.id,
    ])
  })

  it('returns no jobs while there is no canvas', () => {
    expect(jobsForCanvas([job(1, null)], null)).toEqual([])
  })
})

describe('membersOf', () => {
  it('returns the loaded members in member order and names the ones that are missing', () => {
    const result = membersOf([id(3), id(1), id(2)], [image(1), image(3)])
    expect(result.images.map((i) => i.id)).toEqual([id(3), id(1)])
    expect(result.missingIds).toEqual([id(2)])
  })
})

describe('unsaved moves', () => {
  const saved = { [id(1)]: [10, 20] as [number, number] }

  it('overlays a move on top of the saved position and drops it for a null move', () => {
    const moves = new Map<string, PositionOverride>([
      [id(1), null],
      [id(2), [5, 6]],
    ])
    expect(overlayPositions(saved, moves)).toEqual({ [id(2)]: [5, 6] })
    expect(overlayPositions(saved, new Map())).toBe(saved)
  })

  it('turns a batch into request patches, null meaning the automatic place', () => {
    const batch = new Map<string, PositionOverride>([
      [id(1), [1, 2]],
      [id(2), null],
    ])
    expect(patchesOfMoves(batch)).toEqual([
      { imageId: id(1), x: 1, y: 2 },
      { imageId: id(2), x: null, y: null },
    ])
  })

  it('settles only the overrides the saved batch still matches', () => {
    const batch = new Map<string, PositionOverride>([
      [id(1), [1, 2]],
      [id(2), [3, 4]],
    ])
    const current = new Map<string, PositionOverride>([
      [id(1), [1, 2]],
      [id(2), [9, 9]],
    ])
    const settled = settleOverrides(current, batch)
    expect([...settled.keys()]).toEqual([id(2)])
    expect(settleOverrides(new Map(), batch)).toEqual(new Map())
  })

  it('forgets the moves of images that left the canvas', () => {
    const current = new Map<string, PositionOverride>([[id(1), [1, 2]]])
    expect(dropOverrides(current, [id(1)]).size).toBe(0)
    expect(dropOverrides(current, [id(2)])).toBe(current)
  })
})

describe('sameList', () => {
  it('is true only for the same objects in the same order', () => {
    const a = job(1, null)
    const b = job(2, null)
    expect(sameList([a, b], [a, b])).toBe(true)
    expect(sameList([a, b], [b, a])).toBe(false)
    expect(sameList([a], [a, b])).toBe(false)
    expect(sameList([a], [{ ...a }])).toBe(false)
  })
})
