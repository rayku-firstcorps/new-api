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
import type { AuthUser } from '@/stores/auth-store'

/**
 * Two one-time flags of the image pages, kept in `users.setting` (written through the onboarding
 * endpoint) with a per-user localStorage cache so a refresh never brings a dismissed panel back.
 * Every storage access is guarded: storage can be blocked and the pages must still work.
 */

export type ImagesFlagName = 'welcomeDismissed' | 'nextStepShown'
export type ImagesFlags = Record<ImagesFlagName, boolean>

export const NO_IMAGES_FLAGS: ImagesFlags = {
  welcomeDismissed: false,
  nextStepShown: false,
}

/** The key of each flag inside `user.setting` and in the request body. */
export const IMAGES_FLAG_KEYS = {
  welcomeDismissed: 'images_welcome_dismissed',
  nextStepShown: 'images_next_step_shown',
} as const satisfies Record<ImagesFlagName, string>

export function imagesFlagsStorageKey(userId: number): string {
  return `images_onboarding:u_${userId}`
}

function parseFlags(value: unknown): ImagesFlags {
  const source =
    value && typeof value === 'object' ? (value as Record<string, unknown>) : {}
  return {
    welcomeDismissed: source[IMAGES_FLAG_KEYS.welcomeDismissed] === true,
    nextStepShown: source[IMAGES_FLAG_KEYS.nextStepShown] === true,
  }
}

function parseSetting(setting: unknown): Record<string, unknown> {
  if (typeof setting !== 'string') {
    return setting && typeof setting === 'object'
      ? (setting as Record<string, unknown>)
      : {}
  }
  try {
    const parsed: unknown = JSON.parse(setting)
    return parsed && typeof parsed === 'object'
      ? (parsed as Record<string, unknown>)
      : {}
  } catch {
    return {}
  }
}

/** The flags in `user.setting` (a JSON string or an object). */
export function readUserImagesFlags(
  user: Pick<AuthUser, 'setting'> | null | undefined
): ImagesFlags {
  return parseFlags(parseSetting(user?.setting))
}

export function readLocalImagesFlags(userId: number): ImagesFlags {
  try {
    const raw = window.localStorage.getItem(imagesFlagsStorageKey(userId))
    return parseFlags(raw ? JSON.parse(raw) : null)
  } catch {
    return NO_IMAGES_FLAGS
  }
}

export function writeLocalImagesFlag(userId: number, name: ImagesFlagName) {
  try {
    const next = { ...readLocalImagesFlags(userId), [name]: true }
    window.localStorage.setItem(
      imagesFlagsStorageKey(userId),
      JSON.stringify({
        [IMAGES_FLAG_KEYS.welcomeDismissed]: next.welcomeDismissed,
        [IMAGES_FLAG_KEYS.nextStepShown]: next.nextStepShown,
      })
    )
  } catch {
    // Blocked storage: the server value still applies.
  }
}

/** A flag is set when either the server setting or the local cache says so. */
export function readImagesFlags(user: AuthUser): ImagesFlags {
  const remote = readUserImagesFlags(user)
  const local = readLocalImagesFlags(user.id)
  return {
    welcomeDismissed: remote.welcomeDismissed || local.welcomeDismissed,
    nextStepShown: remote.nextStepShown || local.nextStepShown,
  }
}

/** `user.setting` with one flag set, in the same shape (string stays string). */
export function withImagesFlag(
  setting: AuthUser['setting'],
  name: ImagesFlagName
): NonNullable<AuthUser['setting']> {
  const merged = { ...parseSetting(setting), [IMAGES_FLAG_KEYS[name]]: true }
  return typeof setting === 'string' || !setting ? JSON.stringify(merged) : merged
}

// -------------------------------------------------------------------------------- return_to

const RETURN_TO_KEY = 'return_to'
const RETURN_TO_IMAGES = 'images'
/** The marker is only honoured for this long; an old one from an abandoned top-up is dropped. */
export const RETURN_TO_MAX_AGE_MS = 2 * 60 * 60 * 1000

/** Remembers (for this tab) that the user left for the wallet from the image pages. */
export function markReturnToImages(now: number = Date.now()) {
  try {
    window.sessionStorage.setItem(RETURN_TO_KEY, `${RETURN_TO_IMAGES}:${now}`)
  } catch {
    // Blocked storage: the wallet simply shows no "Back to Images" button.
  }
}

/** True for a fresh `images:<timestamp>` marker; an expired one is removed on the way. */
export function hasReturnToImages(now: number = Date.now()): boolean {
  try {
    const raw = window.sessionStorage.getItem(RETURN_TO_KEY)
    const match = raw === null ? null : /^images:(\d{1,15})$/.exec(raw)
    if (!match) return false
    const age = now - Number(match[1])
    if (age >= 0 && age <= RETURN_TO_MAX_AGE_MS) return true
    window.sessionStorage.removeItem(RETURN_TO_KEY)
    return false
  } catch {
    return false
  }
}

export function clearReturnToImages() {
  try {
    if (hasReturnToImages()) window.sessionStorage.removeItem(RETURN_TO_KEY)
  } catch {
    // Ignored on purpose.
  }
}
