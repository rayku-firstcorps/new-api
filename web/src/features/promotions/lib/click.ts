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
/** How many characters of a promotion code the click helpers accept (the server limit). */
const MAX_PROMOTION_CODE_LENGTH = 64

const CLICK_KEY_PREFIX = 'promotion_click_sent:'

/** Codes already counted during this page load; the fallback when sessionStorage is unavailable. */
const sentThisPageLoad = new Set<string>()

type ClickStorage = Pick<Storage, 'getItem' | 'setItem'>

/** Trims the code and rejects empty, oversized or control-character values. */
export function normalizePromotionClickCode(raw: unknown): string | null {
  if (typeof raw !== 'string') return null
  const code = raw.trim()
  if (!code || code.length > MAX_PROMOTION_CODE_LENGTH) return null
  // eslint-disable-next-line no-control-regex
  if (/[\u0000-\u001f\u007f]/.test(code)) return null
  return code
}

export function getPromotionClickKey(code: string): string {
  return `${CLICK_KEY_PREFIX}${code}`
}

function getSessionStorage(): ClickStorage | null {
  try {
    return typeof window === 'undefined' ? null : window.sessionStorage
  } catch {
    return null
  }
}

/** True when this browser session has not counted a click for the code yet. */
export function shouldRecordClick(
  rawCode: unknown,
  storage: ClickStorage | null = getSessionStorage()
): boolean {
  const code = normalizePromotionClickCode(rawCode)
  if (!code || sentThisPageLoad.has(code)) return false
  try {
    return storage?.getItem(getPromotionClickKey(code)) == null
  } catch {
    return true
  }
}

/** Remembers the click for the session, and always for the current page load. */
export function markClickRecorded(
  rawCode: unknown,
  storage: ClickStorage | null = getSessionStorage()
): void {
  const code = normalizePromotionClickCode(rawCode)
  if (!code) return
  sentThisPageLoad.add(code)
  try {
    storage?.setItem(getPromotionClickKey(code), '1')
  } catch {
    // The in-memory mark still limits the count to one per page load.
  }
}

/** Codes whose click request is on its way, so concurrent calls in one page load post once. */
const inFlight = new Set<string>()

/**
 * Sends one click per browser session and normalized code. The send is
 * fire-and-forget: a failure never reaches the page. The click is marked as
 * counted only after the server accepted it, so a failed request (offline,
 * rate limit, rejected code) is tried again on a later visit.
 */
export function recordPromotionClickOnce(
  rawCode: unknown,
  send: (code: string) => Promise<unknown>,
  storage: ClickStorage | null = getSessionStorage()
): boolean {
  const code = normalizePromotionClickCode(rawCode)
  if (!code || inFlight.has(code) || !shouldRecordClick(code, storage)) {
    return false
  }
  inFlight.add(code)
  try {
    void Promise.resolve(send(code))
      .then((response) => {
        const rejected =
          typeof response === 'object' &&
          response !== null &&
          (response as { success?: unknown }).success === false
        if (!rejected) markClickRecorded(code, storage)
      })
      .catch(() => {
        // Attribution must never break the page.
      })
      .finally(() => inFlight.delete(code))
  } catch {
    // Same: a synchronous failure is ignored.
    inFlight.delete(code)
  }
  return true
}

/** Test hook: forget the page-load marks. */
export function resetPromotionClickMemory(): void {
  sentThisPageLoad.clear()
  inFlight.clear()
}
