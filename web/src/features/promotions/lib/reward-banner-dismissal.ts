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

const DISMISS_KEY_PREFIX = 'promotion_reward_banner_dismissed:'

/** Routes where the banner must not cover the first-run flow. */
const QUIET_ROUTE_PREFIXES = ['/onboarding']

export function isRewardBannerQuietRoute(pathname: string): boolean {
  return QUIET_ROUTE_PREFIXES.some(
    (prefix) => pathname === prefix || pathname.startsWith(`${prefix}/`)
  )
}

function dismissKey(userId: number, promotionCode: string): string {
  return `${DISMISS_KEY_PREFIX}u_${userId}:${promotionCode}`
}

/** True when this user closed the banner for the promotion earlier in this browser session. */
export function isRewardBannerDismissed(
  userId: number,
  promotionCode: string
): boolean {
  try {
    return (
      window.sessionStorage.getItem(dismissKey(userId, promotionCode)) === '1'
    )
  } catch {
    return false
  }
}

export function dismissRewardBanner(userId: number, promotionCode: string) {
  try {
    window.sessionStorage.setItem(dismissKey(userId, promotionCode), '1')
  } catch {
    // Blocked storage: the caller keeps its in-memory flag.
  }
}
