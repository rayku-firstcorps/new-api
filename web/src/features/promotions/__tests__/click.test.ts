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
import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest'

import {
  getPromotionClickKey,
  markClickRecorded,
  normalizePromotionClickCode,
  recordPromotionClickOnce,
  resetPromotionClickMemory,
  shouldRecordClick,
} from '../lib/click'

function memoryStorage(initial: Record<string, string> = {}) {
  const data = new Map(Object.entries(initial))
  return {
    getItem: (key: string) => data.get(key) ?? null,
    setItem: (key: string, value: string) => {
      data.set(key, value)
    },
    has: (key: string) => data.has(key),
  }
}

const throwingStorage = {
  getItem: () => {
    throw new Error('blocked')
  },
  setItem: () => {
    throw new Error('blocked')
  },
}

beforeEach(() => resetPromotionClickMemory())
afterEach(() => vi.restoreAllMocks())

describe('normalizePromotionClickCode', () => {
  test.each([
    ['  ad-1 ', 'ad-1'],
    ['a'.repeat(64), 'a'.repeat(64)],
  ])('keeps a valid code %j', (raw, expected) => {
    expect(normalizePromotionClickCode(raw)).toBe(expected)
  })

  test.each([
    [''],
    ['   '],
    ['a'.repeat(65)],
    ['a\nb'],
    [null],
    [undefined],
    [7],
  ])('rejects %j', (raw) => {
    expect(normalizePromotionClickCode(raw)).toBeNull()
  })
})

describe('click de-duplication', () => {
  test('a second visit with the same code in the same session is not counted', () => {
    const storage = memoryStorage()
    expect(shouldRecordClick('ad1', storage)).toBe(true)
    markClickRecorded('ad1', storage)
    expect(storage.has(getPromotionClickKey('ad1'))).toBe(true)
    expect(shouldRecordClick('ad1', storage)).toBe(false)
  })

  test('a different code is counted once on its own', () => {
    const storage = memoryStorage()
    markClickRecorded('ad1', storage)
    expect(shouldRecordClick('ad2', storage)).toBe(true)
  })

  test('the stored mark of an earlier page load blocks the click', () => {
    const storage = memoryStorage({ [getPromotionClickKey('ad1')]: '1' })
    expect(shouldRecordClick('ad1', storage)).toBe(false)
  })

  test('codes that differ only by surrounding spaces share one mark', () => {
    const storage = memoryStorage()
    markClickRecorded(' ad1 ', storage)
    expect(shouldRecordClick('ad1', storage)).toBe(false)
  })

  test('storage that throws never crashes and still limits the count to one per page load', () => {
    expect(shouldRecordClick('ad1', throwingStorage)).toBe(true)
    expect(() => markClickRecorded('ad1', throwingStorage)).not.toThrow()
    expect(shouldRecordClick('ad1', throwingStorage)).toBe(false)
  })

  test('a missing storage behaves like a blocked one', () => {
    expect(shouldRecordClick('ad1', null)).toBe(true)
    markClickRecorded('ad1', null)
    expect(shouldRecordClick('ad1', null)).toBe(false)
  })

  test('an invalid code is never counted', () => {
    expect(shouldRecordClick('', memoryStorage())).toBe(false)
  })
})

describe('recordPromotionClickOnce', () => {
  test('sends the normalized code once and ignores the repeat', () => {
    const send = vi.fn().mockResolvedValue({ success: true })
    const storage = memoryStorage()
    expect(recordPromotionClickOnce(' ad1 ', send, storage)).toBe(true)
    expect(recordPromotionClickOnce('ad1', send, storage)).toBe(false)
    expect(send).toHaveBeenCalledTimes(1)
    expect(send).toHaveBeenCalledWith('ad1')
  })

  test('counts each distinct code once', () => {
    const send = vi.fn().mockResolvedValue({})
    const storage = memoryStorage()
    recordPromotionClickOnce('ad1', send, storage)
    recordPromotionClickOnce('ad2', send, storage)
    expect(send.mock.calls.map((call) => call[0])).toEqual(['ad1', 'ad2'])
  })

  test('a rejected request is swallowed and not marked, so a later visit retries', async () => {
    const send = vi.fn().mockRejectedValue(new Error('offline'))
    const storage = memoryStorage()
    expect(recordPromotionClickOnce('ad1', send, storage)).toBe(true)
    // Once the failed request settles, a retry is allowed and nothing was marked.
    await vi.waitFor(() =>
      expect(recordPromotionClickOnce('ad1', send, storage)).toBe(true)
    )
    expect(storage.has(getPromotionClickKey('ad1'))).toBe(false)
  })

  test('a server answer with success=false (invalid code) is not marked', async () => {
    const send = vi.fn().mockResolvedValue({ success: false })
    const storage = memoryStorage()
    recordPromotionClickOnce('bad', send, storage)
    await vi.waitFor(() => expect(shouldRecordClick('bad', storage)).toBe(true))
    expect(storage.has(getPromotionClickKey('bad'))).toBe(false)
  })

  test('a successful request marks the session once it resolves', async () => {
    const send = vi.fn().mockResolvedValue({ success: true })
    const storage = memoryStorage()
    recordPromotionClickOnce('ad1', send, storage)
    await vi.waitFor(() => expect(storage.has(getPromotionClickKey('ad1'))).toBe(true))
    expect(shouldRecordClick('ad1', storage)).toBe(false)
  })

  test('a second call while the first is in flight does not post again', () => {
    const send = vi.fn(() => new Promise<unknown>(() => {}))
    const storage = memoryStorage()
    expect(recordPromotionClickOnce('ad1', send, storage)).toBe(true)
    expect(recordPromotionClickOnce('ad1', send, storage)).toBe(false)
    expect(send).toHaveBeenCalledTimes(1)
  })

  test('a send that throws synchronously does not escape', () => {
    const send = vi.fn(() => {
      throw new Error('boom')
    })
    expect(() =>
      recordPromotionClickOnce('ad1', send, memoryStorage())
    ).not.toThrow()
  })

  test('with blocked storage the click is sent once per page load', async () => {
    const send = vi.fn().mockResolvedValue({})
    recordPromotionClickOnce('ad1', send, throwingStorage)
    await vi.waitFor(() => expect(shouldRecordClick('ad1', throwingStorage)).toBe(false))
    recordPromotionClickOnce('ad1', send, throwingStorage)
    expect(send).toHaveBeenCalledTimes(1)
  })

  test('an invalid code sends nothing', () => {
    const send = vi.fn()
    expect(recordPromotionClickOnce('   ', send, memoryStorage())).toBe(false)
    expect(send).not.toHaveBeenCalled()
  })
})
