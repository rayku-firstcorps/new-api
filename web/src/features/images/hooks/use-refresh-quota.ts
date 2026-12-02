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
import { useQueryClient } from '@tanstack/react-query'
import { useCallback } from 'react'

import { getSelf } from '@/lib/api'
import { useAuthStore } from '@/stores/auth-store'

import { imageKeys } from './query-keys'

/**
 * Brings the wallet balance (and the subscription lookup behind the access state) up to date
 * after a request finished, so the "no credits" notice and the balance stay honest. A failed
 * refresh is ignored: the next page load reads the balance again.
 */
export function useRefreshQuota() {
  const client = useQueryClient()
  return useCallback(async () => {
    void client.invalidateQueries({ queryKey: imageKeys.subscriptionQuota() })
    try {
      const body = (await getSelf()) as {
        success?: boolean
        data?: { quota?: number; used_quota?: number; request_count?: number }
      }
      const fresh = body.success ? body.data : undefined
      const { user, setUser } = useAuthStore.getState().auth
      if (!fresh || !user) return
      setUser({
        ...user,
        quota: fresh.quota ?? user.quota,
        used_quota: fresh.used_quota ?? user.used_quota,
        request_count: fresh.request_count ?? user.request_count,
      })
    } catch {
      // Ignored on purpose: see above.
    }
  }, [client])
}
