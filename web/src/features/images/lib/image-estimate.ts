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
import type { PricingModel } from '@/features/pricing/types'

/** The pricing fields an estimate reads. */
export type EstimateModel = Pick<
  PricingModel,
  'quota_type' | 'model_price' | 'billing_mode' | 'billing_expr'
> & { billing_plugin_variants?: readonly unknown[] }

/**
 * Estimated credit amount in USD for `count` images of a flat per-request price, or `null` when
 * it cannot be known: no price, a token-based or expression / plugin billed model, or no group
 * ratio. It is never 0 for an unknown price: callers show a dash. Size and quality surcharges are
 * not modelled, so the number is only an estimate and the UI says so.
 */
export function estimateImageUsd(args: {
  pricing: EstimateModel | undefined
  groupRatio: number | undefined
  count: number
}): number | null {
  const { pricing, groupRatio, count } = args
  if (!pricing || pricing.quota_type !== 1) return null
  if (pricing.billing_mode || pricing.billing_expr) return null
  if (pricing.billing_plugin_variants?.length) return null
  const price = pricing.model_price
  if (typeof price !== 'number' || !Number.isFinite(price) || price <= 0) {
    return null
  }
  if (
    typeof groupRatio !== 'number' ||
    !Number.isFinite(groupRatio) ||
    groupRatio <= 0
  ) {
    return null
  }
  if (!Number.isInteger(count) || count < 1) return null
  return price * groupRatio * count
}
