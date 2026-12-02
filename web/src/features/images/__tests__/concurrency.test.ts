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

import { createLimiter } from '../lib/concurrency'

function deferred() {
  let resolve!: () => void
  const promise = new Promise<void>((r) => {
    resolve = r
  })
  return { promise, resolve }
}

describe('createLimiter', () => {
  it('runs at most `max` tasks at once and starts the next in order as slots free up', async () => {
    const limiter = createLimiter(2)
    const gates = [deferred(), deferred(), deferred(), deferred()]
    const started: number[] = []
    const runs = gates.map((gate, i) =>
      limiter.run(async () => {
        started.push(i)
        await gate.promise
        return i
      })
    )

    await Promise.resolve()
    expect(started).toEqual([0, 1])
    expect(limiter.active).toBe(2)
    expect(limiter.waiting).toBe(2)

    gates[0].resolve()
    await runs[0]
    await Promise.resolve()
    expect(started).toEqual([0, 1, 2])

    gates[1].resolve()
    gates[2].resolve()
    gates[3].resolve()
    expect(await Promise.all(runs)).toEqual([0, 1, 2, 3])
    expect(limiter.active).toBe(0)
    expect(limiter.waiting).toBe(0)
  })

  it('frees the slot when a task throws', async () => {
    const limiter = createLimiter(1)
    await expect(
      limiter.run(() => Promise.reject(new Error('boom')))
    ).rejects.toThrow('boom')
    await expect(limiter.run(async () => 'next')).resolves.toBe('next')
    expect(limiter.active).toBe(0)
  })

  it('drops a waiting task whose signal aborts without ever running it', async () => {
    const limiter = createLimiter(1)
    const gate = deferred()
    const first = limiter.run(() => gate.promise)
    const controller = new AbortController()
    let ran = false
    const second = limiter.run(async () => {
      ran = true
    }, controller.signal)

    await Promise.resolve()
    expect(limiter.waiting).toBe(1)
    controller.abort()
    await expect(second).rejects.toBeDefined()
    expect(limiter.waiting).toBe(0)

    gate.resolve()
    await first
    expect(ran).toBe(false)
  })

  it('rejects at once when the signal is already aborted', async () => {
    const limiter = createLimiter(3)
    const controller = new AbortController()
    controller.abort()
    await expect(
      limiter.run(async () => 1, controller.signal)
    ).rejects.toBeDefined()
    expect(limiter.active).toBe(0)
  })
})
