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
  isStaleRename,
  movedElsewhere,
  pendingJobsElsewhere,
  pendingJobsOn,
} from '../lib/canvas-history'
import {
  canvasLimitState,
  validateCanvasName,
  type CanvasSummary,
} from '../lib/image-canvases'
import type { ImageJob } from '../types'

const A = `cnv_${'a'.repeat(20)}`
const B = `cnv_${'b'.repeat(20)}`

const job = (patch: Partial<ImageJob>): ImageJob => ({
  id: `job_${'a'.repeat(20)}`,
  createdAt: '2026-12-01T00:00:00.000Z',
  kind: 'generate',
  status: 'running',
  failureReason: null,
  prompt: 'a red kite',
  model: 'gpt-image-2',
  size: '1024x1024',
  quality: 'low',
  count: 1,
  sourceRef: null,
  canvasId: A,
  requestId: null,
  quota: null,
  resultRefs: [],
  startedAt: null,
  finishedAt: null,
  ...patch,
})

describe('pendingJobsOn', () => {
  it('keeps unfinished requests of the canvas and those sent without a canvas', () => {
    const jobs = [
      job({ id: 'job_1', canvasId: A }),
      job({ id: 'job_2', canvasId: null, status: 'queued' }),
      job({ id: 'job_3', canvasId: B }),
    ]
    expect(pendingJobsOn(jobs, A).map((j) => j.id)).toEqual(['job_1', 'job_2'])
  })

  it('ignores finished requests', () => {
    const jobs = [
      job({ status: 'succeeded' }),
      job({ status: 'failed' }),
      job({ status: 'canceled' }),
    ]
    expect(pendingJobsOn(jobs, A)).toEqual([])
  })

  it('returns nothing before a canvas is known', () => {
    expect(pendingJobsOn([job({})], null)).toEqual([])
  })
})

describe('pendingJobsElsewhere', () => {
  it('counts unfinished requests that belong to another canvas', () => {
    const jobs = [
      job({ canvasId: A }),
      job({ canvasId: B }),
      job({ canvasId: B, status: 'queued' }),
      job({ canvasId: B, status: 'succeeded' }),
      job({ canvasId: null }),
    ]
    expect(pendingJobsElsewhere(jobs, A)).toBe(2)
  })
})

describe('movedElsewhere', () => {
  const remote = { id: B }

  it('reports the other canvas when the tab shows a different one', () => {
    expect(movedElsewhere({ shownId: A, remote, dismissedId: null })).toBe(
      remote
    )
  })

  it('reports nothing when the tab already shows the active canvas', () => {
    expect(movedElsewhere({ shownId: B, remote, dismissedId: null })).toBeNull()
  })

  it('stays quiet about a canvas the viewer already dismissed', () => {
    expect(movedElsewhere({ shownId: A, remote, dismissedId: B })).toBeNull()
  })

  it('reports nothing while no canvas is shown yet', () => {
    expect(
      movedElsewhere({ shownId: null, remote, dismissedId: null })
    ).toBeNull()
  })
})

describe('isStaleRename', () => {
  const summary = { version: 4 } as CanvasSummary

  it('is stale when the server holds a newer version than the one sent', () => {
    expect(isStaleRename(summary, 3)).toBe(true)
  })

  it('is not stale without a server summary or with the same version', () => {
    expect(isStaleRename(null, 3)).toBe(false)
    expect(isStaleRename(summary, 4)).toBe(false)
  })
})

describe('canvas name and limit boundaries', () => {
  it('accepts a 60-character name and rejects a 61-character one', () => {
    expect(validateCanvasName('x'.repeat(60))).toEqual({
      ok: true,
      name: 'x'.repeat(60),
    })
    expect(validateCanvasName('x'.repeat(61))).toEqual({
      ok: false,
      code: 'too_long',
    })
  })

  it('counts an emoji as one character', () => {
    expect(validateCanvasName('🎨'.repeat(60)).ok).toBe(true)
    expect(validateCanvasName('🎨'.repeat(61)).ok).toBe(false)
  })

  it('turns a blank name into untitled and rejects control and bidi characters', () => {
    expect(validateCanvasName('   ')).toEqual({ ok: true, name: null })
    expect(validateCanvasName('a\u0007b')).toEqual({
      ok: false,
      code: 'invalid_chars',
    })
    expect(validateCanvasName('a‮b')).toEqual({
      ok: false,
      code: 'invalid_chars',
    })
  })

  it('warns from 180 canvases and blocks new ones at 200', () => {
    expect(canvasLimitState(179)).toBe('ok')
    expect(canvasLimitState(180)).toBe('near')
    expect(canvasLimitState(199)).toBe('near')
    expect(canvasLimitState(200)).toBe('full')
  })
})
