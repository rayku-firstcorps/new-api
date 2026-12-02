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
import { useState } from 'react'

import { listImages } from '../api'
import { IMAGE_PAGE_MAX, IMAGE_SUMMARY_MAX_PAGES } from '../constants'
import {
  monthRangeUtc,
  summarizeImages,
  type PeriodSummary,
} from '../lib/image-period'
import type { GeneratedImage } from '../types'
import { imageKeys } from './query-keys'

export type MonthSummary = PeriodSummary & {
  /** More images than the page cap: the totals are a lower bound. */
  truncated: boolean
}

/**
 * This month's count and cost of the viewer's own generated and edited images, summed from the
 * library (the same data as My images). Reads at most `IMAGE_SUMMARY_MAX_PAGES` pages and says so
 * when there were more. No request for a visitor who is signed out.
 */
export function useMonthSummary(enabled: boolean) {
  const [now] = useState(() => Date.now())
  const range = monthRangeUtc(now)
  return useQuery({
    queryKey: imageKeys.monthSummary(range.from),
    enabled,
    staleTime: 30_000,
    queryFn: async ({ signal }): Promise<MonthSummary> => {
      const images: GeneratedImage[] = []
      let cursor: string | undefined
      let truncated = false
      for (let page = 0; page < IMAGE_SUMMARY_MAX_PAGES; page += 1) {
        const result = await listImages(
          {
            sort: 'newest',
            limit: IMAGE_PAGE_MAX,
            from: range.from,
            to: range.to,
            cursor,
          },
          { signal }
        )
        images.push(...result.images)
        if (!result.nextCursor) break
        cursor = result.nextCursor
        truncated = page === IMAGE_SUMMARY_MAX_PAGES - 1
      }
      return { ...summarizeImages(images), truncated }
    },
    meta: { errorToast: false },
  })
}
