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
import { beforeEach, describe, expect, it, vi } from 'vitest'

import { buildEvent } from '@/lib/analytics/sanitize'
import { EVENT_WHITELIST } from '@/lib/analytics/whitelist'

import {
  failureBucket,
  trackCanvasCleared,
  trackHistoryOpened,
  trackImageFinished,
  trackImageSubmitted,
  trackIntentUsed,
  trackLinkCreated,
  trackNextStep,
  trackWelcomeCta,
  trackWelcomeDismissed,
  trackWelcomeShown,
} from '../lib/image-analytics'
import type { ImageJob } from '../types'

const trackFeature = vi.hoisted(() => vi.fn())
vi.mock('@/lib/analytics', async (importOriginal) => ({
  ...(await importOriginal<typeof import('@/lib/analytics')>()),
  trackFeature,
}))

const job = (patch: Partial<ImageJob> = {}): ImageJob => ({
  id: 'job_aaaaaaaaaaaaaaaaaaaa',
  createdAt: '2026-12-01T00:00:00.000Z',
  kind: 'generate',
  status: 'succeeded',
  failureReason: null,
  prompt: 'a secret red kite',
  model: 'private-model',
  size: '1024x1024',
  quality: 'high',
  count: 2,
  sourceRef: 'img_bbbbbbbbbbbbbbbbbbbb',
  canvasId: 'cnv_cccccccccccccccccccc',
  requestId: 'req-123',
  quota: 987654,
  resultRefs: ['img_dddddddddddddddddddd', 'img_eeeeeeeeeeeeeeeeeeee'],
  startedAt: null,
  finishedAt: null,
  ...patch,
})

beforeEach(() => trackFeature.mockClear())

describe('image analytics events', () => {
  it('reports a submitted generation with its image count only', () => {
    trackImageSubmitted(job({ count: 3 }))
    expect(trackFeature).toHaveBeenCalledTimes(1)
    expect(trackFeature).toHaveBeenCalledWith('images.generate_submitted', {
      count: 3,
    })
  })

  it('reports a submitted edit under its own event', () => {
    trackImageSubmitted(job({ kind: 'edit', count: 1 }))
    expect(trackFeature).toHaveBeenCalledWith('images.edit_submitted', {
      count: 1,
    })
  })

  it('keeps counts inside the whitelist bounds', () => {
    trackImageSubmitted(job({ count: 500 }))
    trackImageSubmitted(job({ count: 0 }))
    expect(trackFeature.mock.calls.map((call) => call[1])).toEqual([
      { count: 8 },
      { count: 1 },
    ])
  })

  it('reports success with the number of saved images and whether it was an edit', () => {
    trackImageFinished(job({ kind: 'edit' }))
    expect(trackFeature).toHaveBeenCalledWith('images.generate_succeeded', {
      edit: true,
      count: 2,
    })
  })

  it('reports a failure with the failure reason enum', () => {
    trackImageFinished(
      job({ status: 'failed', failureReason: 'content_policy', resultRefs: [] })
    )
    expect(trackFeature).toHaveBeenCalledWith('images.generate_failed', {
      edit: false,
      failure_reason: 'content_policy',
    })
  })

  it('does not report a canceled request or one that is still running', () => {
    trackImageFinished(job({ status: 'canceled' }))
    trackImageFinished(job({ status: 'running' }))
    expect(trackFeature).not.toHaveBeenCalled()
  })

  it('maps a missing or unknown failure reason to other', () => {
    expect(failureBucket(null)).toBe('other')
    expect(failureBucket('a prompt-shaped string')).toBe('other')
    expect(failureBucket('timeout')).toBe('timeout')
  })

  it('reports canvas, history and link events without any property', () => {
    trackCanvasCleared()
    trackHistoryOpened()
    trackLinkCreated()
    expect(trackFeature.mock.calls).toEqual([
      ['images.canvas_cleared'],
      ['images.history_opened'],
      ['images.link_created'],
    ])
  })

  it('never puts a prompt, id, model, request id or amount into any event', () => {
    trackImageSubmitted(job())
    trackImageSubmitted(job({ kind: 'edit' }))
    trackImageFinished(job())
    trackImageFinished(job({ status: 'failed', failureReason: 'timeout' }))
    const sent = JSON.stringify(trackFeature.mock.calls)
    for (const secret of [
      'secret',
      'kite',
      'private-model',
      'req-123',
      '987654',
      'img_',
      'cnv_',
      'job_',
    ]) {
      expect(sent).not.toContain(secret)
    }
  })
})

describe('welcome and first-image events', () => {
  beforeEach(() => trackFeature.mockClear())

  it('send only enums, never an id, a prompt or an amount', () => {
    trackWelcomeShown()
    trackWelcomeCta()
    trackWelcomeDismissed()
    trackIntentUsed('use')
    trackNextStep('keys')
    expect(trackFeature.mock.calls).toEqual([
      ['images.welcome_shown'],
      ['images.welcome_cta'],
      ['images.welcome_dismissed'],
      ['images.intent_used', { kind: 'use' }],
      ['images.next_step', { action: 'keys' }],
    ])
  })
})

describe('image events in the analytics whitelist', () => {
  it('lists exactly the image events, all as feature_use', () => {
    const names = Object.keys(EVENT_WHITELIST)
      .filter((key) => key.split('|')[1].startsWith('images.'))
      .sort()
    expect(names).toEqual(
      [
        'feature_use|images.canvas_cleared',
        'feature_use|images.edit_submitted',
        'feature_use|images.generate_failed',
        'feature_use|images.generate_submitted',
        'feature_use|images.generate_succeeded',
        'feature_use|images.history_opened',
        'feature_use|images.intent_used',
        'feature_use|images.link_created',
        'feature_use|images.next_step',
        'feature_use|images.welcome_cta',
        'feature_use|images.welcome_dismissed',
        'feature_use|images.welcome_shown',
      ].sort()
    )
  })

  it('drops free text and unknown values that sneak into the props', () => {
    const event = buildEvent('feature_use', 'images.generate_failed', {
      props: {
        edit: true,
        failure_reason: 'timeout',
        prompt: 'a secret red kite',
        canvas_name: 'My canvas',
      },
    })
    expect(event?.props).toEqual({ edit: true, failure_reason: 'timeout' })
    const wrongReason = buildEvent('feature_use', 'images.generate_failed', {
      props: { failure_reason: 'a secret red kite' },
    })
    expect(wrongReason?.props ?? {}).toEqual({})
  })

  it('drops a count outside the allowed range', () => {
    const event = buildEvent('feature_use', 'images.generate_submitted', {
      props: { count: 9 },
    })
    expect(event?.props ?? {}).toEqual({})
  })
})
