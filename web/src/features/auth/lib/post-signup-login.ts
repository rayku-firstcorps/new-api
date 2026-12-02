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
import type { LoginPayload, LoginResponse } from '../types'

/** How long to wait for Turnstile to issue a new single-use token. */
export const FRESH_TOKEN_TIMEOUT_MS = 15_000

/**
 * Hands the next Turnstile token to whoever is waiting for it. The widget's
 * `onVerify` calls `deliver`; the auto sign-in calls `wait` right before it
 * resets the widget, so a fast token cannot be missed.
 */
export function createTokenWaiter() {
  let pending: ((token: string | null) => void) | null = null

  return {
    deliver(token: string) {
      if (token) pending?.(token)
    },
    wait(timeoutMs = FRESH_TOKEN_TIMEOUT_MS): Promise<string | null> {
      pending?.(null)
      return new Promise((resolve) => {
        const finish = (token: string | null) => {
          clearTimeout(timer)
          if (pending === finish) pending = null
          resolve(token)
        }
        const timer = setTimeout(() => finish(null), timeoutMs)
        pending = finish
      })
    },
  }
}

export type PostSignupLoginInput = {
  username: string
  password: string
  passwordEncryptionEnabled: boolean
  turnstileEnabled: boolean
  /** Resolves with a token the registration request has not used, or `null`. */
  getFreshTurnstileToken: () => Promise<string | null>
  login: (payload: LoginPayload) => Promise<LoginResponse>
}

export type PostSignupLoginResult =
  | { ok: true; data: NonNullable<LoginResponse['data']> }
  | { ok: false }

/**
 * Signs the just-registered user in with the credentials still held by the
 * form. Never throws and never reports why it failed: any problem (no fresh
 * human check, rejected login, network error) is `{ ok: false }`, and the
 * caller falls back to the regular sign-in page. The password is only passed
 * to `login`; it is not stored, logged or put into an error.
 */
export async function signInAfterRegister(
  input: PostSignupLoginInput
): Promise<PostSignupLoginResult> {
  let turnstile = ''
  if (input.turnstileEnabled) {
    const token = await input.getFreshTurnstileToken()
    if (!token) return { ok: false }
    turnstile = token
  }

  try {
    const res = await input.login({
      username: input.username,
      password: input.password,
      turnstile,
      passwordEncryptionEnabled: input.passwordEncryptionEnabled,
    })
    if (!res.success || !res.data) return { ok: false }
    return { ok: true, data: res.data }
  } catch {
    return { ok: false }
  }
}
