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
import { useMemo, useState } from 'react'

import { getUserGroups, getUserModels } from '@/features/playground/api'
import { getGroupFallback } from '@/features/playground/lib/options/playground-option-utils'
import type { GroupOption } from '@/features/playground/types'
import { requireServerSuccess } from '@/lib/server-error-message'
import { useAuthStore } from '@/stores/auth-store'

import type { ImageModelConfig, ImageStudioConfig } from '../types'
import { imageKeys } from './query-keys'

/**
 * The groups the user may bill to and the models the composer offers: the studio's own list
 * (`config.models`) intersected with the models the chosen group can use (the same two endpoints
 * the playground uses). A visitor who is signed out sees the studio's list as it is (read-only).
 * The group is the user's own one when it is usable, otherwise the playground's fallback.
 */
export function useComposerOptions(args: {
  config: ImageStudioConfig | null
  signedIn: boolean
}) {
  const userGroup = useAuthStore((s) => s.auth.user?.group)
  const [picked, setPicked] = useState<string | null>(null)

  const groupsQuery = useQuery({
    queryKey: imageKeys.groups(),
    queryFn: async () => requireServerSuccess(await getUserGroups()),
    enabled: args.signedIn,
    staleTime: 60_000,
    meta: { errorToast: false },
  })
  const groups: GroupOption[] = useMemo(
    () => groupsQuery.data ?? [],
    [groupsQuery.data]
  )

  const group = useMemo(() => {
    const has = (value: string | null | undefined): value is string =>
      !!value && groups.some((g) => g.value === value)
    if (has(picked)) return picked
    if (has(userGroup)) return userGroup
    return getGroupFallback(groups, '') ?? ''
  }, [groups, picked, userGroup])

  const modelsQuery = useQuery({
    queryKey: imageKeys.groupModels(group),
    queryFn: async () => requireServerSuccess(await getUserModels(group)),
    enabled: args.signedIn && group !== '',
    staleTime: 60_000,
    meta: { errorToast: false },
  })

  const configured = args.config?.models
  const models: ImageModelConfig[] = useMemo(() => {
    if (!configured) return []
    if (!args.signedIn) return configured
    const usable = new Set((modelsQuery.data ?? []).map((m) => m.value))
    return configured.filter((m) => usable.has(m.model))
  }, [configured, args.signedIn, modelsQuery.data])

  const loading =
    args.config === null ||
    (args.signedIn &&
      (groupsQuery.isPending || (group !== '' && modelsQuery.isPending)))

  return {
    groups,
    group,
    setGroup: setPicked,
    models,
    loading,
    /** Failed to load the user's groups or models: the composer says so instead of "no models". */
    failed: args.signedIn && (groupsQuery.isError || modelsQuery.isError),
  }
}
