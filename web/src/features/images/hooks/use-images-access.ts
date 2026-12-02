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
import { useQuery } from '@tanstack/react-query'

import { getSelfSubscriptionFull } from '@/features/subscriptions/api'
import { useAuthStore } from '@/stores/auth-store'

import { imageAccess, subscriptionsHaveQuota } from '../lib/image-access'
import type { ImageAccess } from '../types'
import { imageKeys } from './query-keys'

export type ImagesAccess = {
  access: ImageAccess
  signedIn: boolean
  /** Signed-out visitors and a session that is still resolving cannot favourite, delete or generate. */
  readOnly: boolean
}

/**
 * What the visitor may do on the public image pages, from the auth store (selector
 * subscriptions) plus, only for a signed-in user with an empty wallet, the active subscriptions.
 * A failed subscription lookup lets the user through: the server decides at generation time.
 */
export function useImagesAccess(): ImagesAccess {
  const user = useAuthStore((s) => s.auth.user)
  const bootstrapState = useAuthStore((s) => s.auth.bootstrapState)
  const signedIn = user !== null
  const walletEmpty = user !== null && (user.quota ?? 0) <= 0

  const subscriptions = useQuery({
    queryKey: imageKeys.subscriptionQuota(),
    queryFn: async () => (await getSelfSubscriptionFull()).data?.subscriptions,
    enabled: walletEmpty,
    staleTime: 60_000,
    retry: false,
    meta: { errorToast: false },
  })

  const resolving = !signedIn && bootstrapState !== 'complete'
  const lookingUp = walletEmpty && subscriptions.isPending
  const hasQuota =
    !walletEmpty ||
    subscriptions.isError ||
    subscriptionsHaveQuota(subscriptions.data)

  const access = imageAccess({
    loading: resolving || lookingUp,
    signedIn,
    hasQuota,
  })
  return {
    access,
    signedIn,
    readOnly: access === 'signed_out' || access === 'loading',
  }
}
