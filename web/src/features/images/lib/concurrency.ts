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
/**
 * A small FIFO limiter: at most `max` tasks run at once, the rest wait in order. A waiting task
 * whose signal aborts is dropped without ever running. Used so a gallery of hundreds of private
 * images never opens hundreds of requests at the same time.
 */
export type Limiter = {
  run: <T>(task: () => Promise<T>, signal?: AbortSignal) => Promise<T>
  /** Tasks running right now. */
  readonly active: number
  /** Tasks waiting for a slot. */
  readonly waiting: number
}

export function createLimiter(max: number): Limiter {
  const limit = Math.max(1, Math.floor(max))
  let active = 0
  const queue: (() => void)[] = []

  const release = () => {
    active -= 1
    queue.shift()?.()
  }

  const acquire = (signal?: AbortSignal): Promise<void> =>
    new Promise<void>((resolve, reject) => {
      if (signal?.aborted) {
        reject(signal.reason ?? new DOMException('Aborted', 'AbortError'))
        return
      }
      const start = () => {
        signal?.removeEventListener('abort', onAbort)
        active += 1
        resolve()
      }
      const onAbort = () => {
        const index = queue.indexOf(start)
        if (index >= 0) queue.splice(index, 1)
        reject(signal?.reason ?? new DOMException('Aborted', 'AbortError'))
      }
      if (active < limit) {
        start()
        return
      }
      signal?.addEventListener('abort', onAbort, { once: true })
      queue.push(start)
    })

  return {
    async run(task, signal) {
      await acquire(signal)
      try {
        return await task()
      } finally {
        release()
      }
    },
    get active() {
      return active
    },
    get waiting() {
      return queue.length
    },
  }
}
