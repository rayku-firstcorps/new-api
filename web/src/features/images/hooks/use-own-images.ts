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

import { listImages } from '../api'
import {
  buildImageListParams,
  DEFAULT_IMAGE_QUERY,
  withoutUploads,
} from '../lib/image-gallery'
import { imageKeys } from './query-keys'

export type OwnImages = 'loading' | 'none' | 'some' | 'unknown'

/**
 * Whether the signed-in viewer already has pictures of their own: one small library request (five
 * newest; uploads do not count, as in "My images"). It sits under the library key family, so a
 * finished job refreshes it. A failed lookup is `unknown`: callers treat it as "do not nag".
 */
export function useOwnImages(enabled: boolean): OwnImages {
  const query = useQuery({
    queryKey: imageKeys.hasOwn(),
    queryFn: async ({ signal }) => {
      const page = await listImages(
        buildImageListParams(DEFAULT_IMAGE_QUERY, { limit: 5 }),
        { signal }
      )
      return withoutUploads(page.images).length > 0 || page.nextCursor !== null
    },
    enabled,
    staleTime: 30_000,
    retry: false,
    meta: { errorToast: false },
  })
  if (!enabled) return 'unknown'
  if (query.isPending) return 'loading'
  if (query.isError) return 'unknown'
  return query.data ? 'some' : 'none'
}
