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
import type { ImageAccess } from '../types'

/**
 * What the visitor may do on the public image pages. UX only: the server decides.
 * - `loading` while the session is still resolving;
 * - `signed_out`: browse the showcase, nothing else;
 * - `no_quota`: signed in but clearly without credits (generation blocked, add credits);
 * - `ok` otherwise.
 */
export function imageAccess(args: {
  loading: boolean
  signedIn: boolean
  hasQuota: boolean
}): ImageAccess {
  if (args.loading) return 'loading'
  if (!args.signedIn) return 'signed_out'
  return args.hasQuota ? 'ok' : 'no_quota'
}

type SubscriptionLike = {
  subscription?: { amount_total?: number; amount_used?: number } | null
}

/**
 * Whether an active subscription still has quota (`amount_total === 0` means unlimited).
 * Used only when the wallet balance is empty.
 */
export function subscriptionsHaveQuota(
  records: readonly SubscriptionLike[] | null | undefined
): boolean {
  return (records ?? []).some((record) => {
    const sub = record.subscription
    if (!sub) return false
    const total = sub.amount_total ?? 0
    if (total === 0) return true
    return total - (sub.amount_used ?? 0) > 0
  })
}
