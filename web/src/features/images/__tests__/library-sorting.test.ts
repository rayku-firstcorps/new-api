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
  failureIsRetryable,
  failureMayHaveCharged,
  groupByJob,
  isTerminal,
  jobProgressKey,
  nextPollDelay,
  sortImages,
} from '../lib/images'
import type { GeneratedImage, ImageJob } from '../types'

const base = (over: Partial<GeneratedImage>): GeneratedImage => ({
  id: 'img_00000000000000000001',
  jobId: null,
  createdAt: '2026-12-01T10:00:00.000Z',
  model: 'm',
  prompt: 'p',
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
  ...over,
})

describe('sortImages', () => {
  const same = '2026-12-01T10:00:00.000Z'
  const items = Array.from({ length: 8 }, (_, i) =>
    base({
      id: `img_${String(i % 5).padStart(19, '0')}${i}`,
      createdAt:
        i < 4 ? same : new Date(Date.parse(same) - i * 1000).toISOString(),
    })
  )

  it('sorts oldest as the exact reverse of newest, ties broken by id', () => {
    const newest = sortImages(items, 'newest')
    const oldest = sortImages(items, 'oldest')
    expect(oldest.map((i) => i.id)).toEqual(
      [...newest].reverse().map((i) => i.id)
    )
    for (let i = 1; i < newest.length; i++) {
      expect(Date.parse(newest[i - 1].createdAt)).toBeGreaterThanOrEqual(
        Date.parse(newest[i].createdAt)
      )
    }
  })

  it('does not depend on the input order and does not mutate it', () => {
    const copy = [...items]
    const sorted = sortImages([...items].reverse(), 'newest')
    expect(sorted.map((i) => i.id)).toEqual(
      sortImages(items, 'newest').map((i) => i.id)
    )
    expect(items).toEqual(copy)
  })
})

describe('groupByJob', () => {
  it('puts the images of a job next to each other and keeps loose images in place', () => {
    const a1 = base({ id: 'img_a1', jobId: 'job_a' })
    const b = base({ id: 'img_b', jobId: 'job_b' })
    const loose = base({ id: 'img_loose', jobId: null })
    const a2 = base({ id: 'img_a2', jobId: 'job_a' })
    expect(groupByJob([a1, b, loose, a2]).map((i) => i.id)).toEqual([
      'img_a1',
      'img_a2',
      'img_b',
      'img_loose',
    ])
  })
})

describe('job status helpers', () => {
  const job = (
    over: Partial<ImageJob>
  ): Pick<ImageJob, 'status' | 'resultRefs' | 'count'> => ({
    status: 'queued',
    resultRefs: [],
    count: 2,
    ...over,
  })

  it('knows terminal states', () => {
    expect(isTerminal('queued')).toBe(false)
    expect(isTerminal('running')).toBe(false)
    for (const s of ['succeeded', 'failed', 'canceled'] as const) {
      expect(isTerminal(s)).toBe(true)
    }
  })

  it('maps a job to a progress key; fewer results than requested is partial', () => {
    expect(jobProgressKey(job({}))).toBe('queued')
    expect(jobProgressKey(job({ status: 'running' }))).toBe('running')
    expect(
      jobProgressKey(job({ status: 'succeeded', resultRefs: ['a', 'b'] }))
    ).toBe('succeeded')
    expect(
      jobProgressKey(job({ status: 'succeeded', resultRefs: ['a'] }))
    ).toBe('partial')
    expect(jobProgressKey(job({ status: 'failed' }))).toBe('failed')
  })

  it('polls every 2s, growing to 5s, and never goes below or above', () => {
    expect(nextPollDelay(0)).toBe(2000)
    expect(nextPollDelay(2)).toBe(3000)
    expect(nextPollDelay(6)).toBe(5000)
    expect(nextPollDelay(500)).toBe(5000)
    expect(nextPollDelay(-3)).toBe(2000)
    expect(nextPollDelay(Number.NaN)).toBe(2000)
  })

  it('retries only upstream failures and timeouts', () => {
    expect(failureIsRetryable('upstream_error')).toBe(true)
    expect(failureIsRetryable('timeout')).toBe(true)
    for (const r of [
      'content_policy',
      'quota_insufficient',
      'storage_error',
      'interrupted',
      'invalid_response',
    ] as const) {
      expect(failureIsRetryable(r)).toBe(false)
    }
  })

  it('flags the failures that may already have been billed', () => {
    expect(failureMayHaveCharged('interrupted')).toBe(true)
    expect(failureMayHaveCharged('storage_error')).toBe(true)
    expect(failureMayHaveCharged('timeout')).toBe(true)
    expect(failureMayHaveCharged('content_policy')).toBe(false)
    expect(failureMayHaveCharged('quota_insufficient')).toBe(false)
  })
})
