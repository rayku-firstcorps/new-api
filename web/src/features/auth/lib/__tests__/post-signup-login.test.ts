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
import { afterEach, describe, expect, test, vi } from 'vitest'

import type { AuthBundle } from '@/stores/auth-store'

import {
  FRESH_TOKEN_TIMEOUT_MS,
  createTokenWaiter,
  signInAfterRegister,
  type PostSignupLoginInput,
} from '../post-signup-login'

const bundle = { access_token: 'a' } as unknown as AuthBundle

function input(overrides: Partial<PostSignupLoginInput> = {}) {
  const login = vi.fn<PostSignupLoginInput['login']>().mockResolvedValue({
    success: true,
    message: '',
    data: bundle,
  })
  const getFreshTurnstileToken = vi
    .fn<PostSignupLoginInput['getFreshTurnstileToken']>()
    .mockResolvedValue('fresh')
  const value: PostSignupLoginInput = {
    username: 'new-user',
    password: 'S3cret-pass',
    passwordEncryptionEnabled: false,
    turnstileEnabled: false,
    getFreshTurnstileToken,
    login,
    ...overrides,
  }
  return { value, login, getFreshTurnstileToken }
}

afterEach(() => {
  vi.useRealTimers()
})

describe('signInAfterRegister', () => {
  test('without a human check it logs in directly and returns the result', async () => {
    const { value, login, getFreshTurnstileToken } = input()

    const result = await signInAfterRegister(value)

    expect(result).toEqual({ ok: true, data: bundle })
    expect(login).toHaveBeenCalledWith({
      username: 'new-user',
      password: 'S3cret-pass',
      turnstile: '',
      passwordEncryptionEnabled: false,
    })
    expect(getFreshTurnstileToken).not.toHaveBeenCalled()
  })

  test('with the human check on it logs in with the fresh token', async () => {
    const { value, login } = input({ turnstileEnabled: true })

    await signInAfterRegister(value)

    expect(login).toHaveBeenCalledWith(
      expect.objectContaining({ turnstile: 'fresh' })
    )
  })

  test('no fresh token in time means no login at all', async () => {
    const { value, login } = input({
      turnstileEnabled: true,
      getFreshTurnstileToken: vi.fn().mockResolvedValue(null),
    })

    expect(await signInAfterRegister(value)).toEqual({ ok: false })
    expect(login).not.toHaveBeenCalled()
  })

  test('a rejected login falls back without exposing a reason', async () => {
    const { value } = input({
      login: vi.fn().mockResolvedValue({ success: false, message: 'bad' }),
    })
    expect(await signInAfterRegister(value)).toEqual({ ok: false })
  })

  test('a thrown login falls back and the password is not in the result', async () => {
    const { value } = input({
      login: vi.fn().mockRejectedValue(new Error('network')),
    })
    const result = await signInAfterRegister(value)
    expect(result).toEqual({ ok: false })
    expect(JSON.stringify(result)).not.toContain('S3cret-pass')
  })

  test('a success response without data falls back', async () => {
    const { value } = input({
      login: vi.fn().mockResolvedValue({ success: true, message: '' }),
    })
    expect(await signInAfterRegister(value)).toEqual({ ok: false })
  })
})

describe('createTokenWaiter', () => {
  test('resolves with the next delivered token', async () => {
    const waiter = createTokenWaiter()
    const waiting = waiter.wait()
    waiter.deliver('next')
    await expect(waiting).resolves.toBe('next')
  })

  test('ignores empty tokens and resolves null after the timeout', async () => {
    vi.useFakeTimers()
    const waiter = createTokenWaiter()
    const waiting = waiter.wait()

    waiter.deliver('')
    await vi.advanceTimersByTimeAsync(FRESH_TOKEN_TIMEOUT_MS)

    await expect(waiting).resolves.toBeNull()
  })

  test('a token delivered with nobody waiting is dropped, not kept for later', async () => {
    vi.useFakeTimers()
    const waiter = createTokenWaiter()
    waiter.deliver('stale')
    const waiting = waiter.wait(1000)
    await vi.advanceTimersByTimeAsync(1000)
    await expect(waiting).resolves.toBeNull()
  })
})
