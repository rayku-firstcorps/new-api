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
  cancelModeOf,
  failureActions,
  jobToParams,
  restorableJobs,
  visibleJobIds,
} from '../lib/image-job-ui'
import { nextPollDelay } from '../lib/images'
import type { ImageJob } from '../types'

function job(patch: Partial<ImageJob> & { id: string }): ImageJob {
  return {
    createdAt: '2026-12-02T10:00:00.000Z',
    kind: 'generate',
    status: 'running',
    failureReason: null,
    prompt: 'p',
    model: 'm',
    size: '1024x1024',
    quality: 'high',
    count: 1,
    sourceRef: null,
    canvasId: null,
    requestId: null,
    quota: null,
    resultRefs: [],
    startedAt: null,
    finishedAt: null,
    ...patch,
  }
}

describe('cancelModeOf', () => {
  it('really cancels a queued request', () => {
    expect(cancelModeOf({ status: 'queued' })).toBe('cancel')
  })

  it('only stops waiting for a running request', () => {
    expect(cancelModeOf({ status: 'running' })).toBe('stop_waiting')
  })

  it.each(['succeeded', 'failed', 'canceled'] as const)(
    'offers nothing for a %s request',
    (status) => {
      expect(cancelModeOf({ status })).toBeNull()
    }
  )
})

describe('restorableJobs', () => {
  it('restores unfinished jobs the page does not track yet, oldest first', () => {
    const active = [
      job({ id: 'job_b', createdAt: '2026-12-02T10:05:00.000Z' }),
      job({ id: 'job_a', status: 'queued' }),
      job({ id: 'job_done', status: 'succeeded' }),
      job({ id: 'job_known' }),
      job({ id: 'job_hidden' }),
    ]
    const restored = restorableJobs(
      active,
      ['job_known'],
      new Set(['job_hidden'])
    )
    expect(restored.map((j) => j.id)).toEqual(['job_a', 'job_b'])
  })
})

describe('visibleJobIds', () => {
  it('drops dismissed jobs and keeps the order', () => {
    expect(visibleJobIds(['a', 'b', 'c'], new Set(['b']))).toEqual(['a', 'c'])
  })
})

describe('failureActions', () => {
  it('offers no retry when the model has no price, because a retry can never work', () => {
    const actions = failureActions('model_unavailable')
    expect(actions.retry).toBe(false)
    expect(actions.checkUsage).toBe(false)
    expect(actions.addCredits).toBe(false)
  })

  it('only retries an upstream error or a timeout as it is', () => {
    expect(failureActions('upstream_error').retry).toBe(true)
    expect(failureActions('timeout').retry).toBe(true)
    expect(failureActions('content_policy').retry).toBe(false)
    expect(failureActions('interrupted').retry).toBe(false)
    expect(failureActions('storage_error').retry).toBe(false)
  })

  it('sends a lack of credits to the wallet instead of offering to edit the prompt', () => {
    const actions = failureActions('quota_insufficient')
    expect(actions.addCredits).toBe(true)
    expect(actions.editPrompt).toBe(false)
  })

  it.each(['interrupted', 'storage_error', 'timeout'] as const)(
    'points a %s failure at the usage log because it may have been charged',
    (reason) => {
      expect(failureActions(reason).checkUsage).toBe(true)
    }
  )
})

describe('jobToParams', () => {
  it('returns the values the composer needs to repeat the request', () => {
    expect(
      jobToParams(job({ id: 'job_a', sourceRef: 'tpl_3', count: 2 }))
    ).toEqual({
      model: 'm',
      prompt: 'p',
      size: '1024x1024',
      quality: 'high',
      count: 2,
      sourceRef: 'tpl_3',
    })
  })
})

describe('nextPollDelay while the page is hidden', () => {
  it('polls every 15 seconds regardless of the attempt', () => {
    expect(nextPollDelay(0, true)).toBe(15_000)
    expect(nextPollDelay(40, true)).toBe(15_000)
  })

  it('keeps the visible schedule of 2 to 5 seconds', () => {
    expect(nextPollDelay(0, false)).toBe(2000)
    expect(nextPollDelay(99, false)).toBe(5000)
  })
})
