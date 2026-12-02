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
import {
  keepPreviousData,
  useInfiniteQuery,
  useQuery,
} from '@tanstack/react-query'
import { useMemo } from 'react'

import { listImages, listImagesByRefs, listShowcase } from '../api'
import { flattenPages } from '../lib/image-cache'
import { buildImageListParams, imageListQuery } from '../lib/image-gallery'
import type { ImageQuery } from '../types'
import { imageKeys } from './query-keys'

/**
 * The gallery list for a query, loaded page by page. The showcase tab reads the public template
 * list (search only); My images reads the viewer's library with every filter. Signed-out visitors
 * never request My images (`enabled` is false and the page shows a sign-in state).
 */
export function useImageLibrary(query: ImageQuery, enabled = true) {
  const listQuery = imageListQuery(query)
  const result = useInfiniteQuery({
    queryKey: imageKeys.list(listQuery),
    initialPageParam: null as string | null,
    queryFn: ({ pageParam, signal }) =>
      listQuery.scope === 'showcase'
        ? listShowcase({ q: listQuery.q, cursor: pageParam }, { signal })
        : listImages(buildImageListParams(listQuery, { cursor: pageParam }), {
            signal,
          }),
    getNextPageParam: (last) => last.nextCursor,
    enabled,
    staleTime: 30_000,
  })
  const images = useMemo(() => flattenPages(result.data), [result.data])
  return {
    images,
    total: result.data?.pages[0]?.total ?? null,
    isLoading: result.isLoading,
    isError: result.isError,
    isFetchingNextPage: result.isFetchingNextPage,
    hasNextPage: result.hasNextPage,
    fetchNextPage: result.fetchNextPage,
    refetch: result.refetch,
  }
}

/** Exact lookup by reference (canvas members, history covers); unknown refs are skipped. */
export function useImagesByRefs(refs: readonly string[], enabled = true) {
  return useQuery({
    queryKey: imageKeys.byRefs(refs),
    queryFn: ({ signal }) => listImagesByRefs(refs, { signal }),
    enabled: enabled && refs.length > 0,
    staleTime: 30_000,
    // The canvas adds and removes members all the time: keep the nodes on screen while the new
    // list loads.
    placeholderData: keepPreviousData,
    meta: { errorToast: false },
  })
}
