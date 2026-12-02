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
import { useMemo } from 'react'

import { getPricing } from '@/features/pricing/api'
import { requireServerSuccess } from '@/lib/server-error-message'

import { estimateImageUsd } from '../lib/image-estimate'
import { imageKeys } from './query-keys'

/**
 * Estimated cost of the request in USD (credit units), or `null` when `/api/pricing` cannot tell
 * (module off, token or expression billing, unknown group ratio). The pricing page may be
 * disabled, so a failed lookup is silent and the cost line shows a dash.
 */
export function useImageEstimate(args: {
  model: string
  group: string
  count: number
  enabled: boolean
}): number | null {
  const query = useQuery({
    queryKey: imageKeys.pricing(),
    queryFn: async () => requireServerSuccess(await getPricing()),
    enabled: args.enabled,
    staleTime: 5 * 60 * 1000,
    retry: false,
    meta: { errorToast: false },
  })
  const data = query.data
  return useMemo(() => {
    if (!data) return null
    const pricing = data.data?.find((m) => m.model_name === args.model)
    const ratio =
      data.usable_group?.[args.group]?.ratio ?? data.group_ratio?.[args.group]
    return estimateImageUsd({
      pricing,
      groupRatio: typeof ratio === 'number' ? ratio : undefined,
      count: args.count,
    })
  }, [data, args.model, args.group, args.count])
}
