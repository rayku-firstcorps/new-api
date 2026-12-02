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
 * What the sign-up page's gallery preview reads from the public promotion
 * response. The payload is parsed from `unknown`: the response is shared with
 * the landing dialog's query, and an older server may omit any field.
 */
export type PreviewPromotion = {
  title: string
  activityType: 'quota_reward' | 'trial_coupon' | 'none'
  /** Quota units; 0 when there is nothing to show. */
  rewardQuota: number
  recommendedStart: 'none' | 'images' | 'playground' | 'coding' | 'api'
}

export type PreviewRewardKind = 'quota_reward' | 'trial_coupon' | 'none'

const ACTIVITY_TYPES = ['quota_reward', 'trial_coupon', 'none'] as const
const RECOMMENDED_STARTS = [
  'none',
  'images',
  'playground',
  'coding',
  'api',
] as const

const MAX_TITLE_LENGTH = 80

function pick<T extends string>(
  value: unknown,
  allowed: readonly T[],
  fallback: T
): T {
  return allowed.find((item) => item === value) ?? fallback
}

export function parsePreviewPromotion(raw: unknown): PreviewPromotion | null {
  if (!raw || typeof raw !== 'object') return null
  const data = raw as Record<string, unknown>

  const title =
    typeof data.landing_title === 'string' ? data.landing_title.trim() : ''
  const quota = data.display_reward_quota

  return {
    title: title.slice(0, MAX_TITLE_LENGTH),
    activityType: pick(data.activity_type, ACTIVITY_TYPES, 'none'),
    rewardQuota:
      typeof quota === 'number' && Number.isFinite(quota) && quota > 0
        ? Math.floor(quota)
        : 0,
    recommendedStart: pick(data.recommended_start, RECOMMENDED_STARTS, 'none'),
  }
}

/** Which reward sentence the preview shows; `none` falls back to the site-wide bonus hint. */
export function previewRewardKind(
  promotion: PreviewPromotion
): PreviewRewardKind {
  if (promotion.rewardQuota <= 0) return 'none'
  if (promotion.activityType === 'quota_reward') return 'quota_reward'
  if (promotion.activityType === 'trial_coupon') return 'trial_coupon'
  return 'none'
}
