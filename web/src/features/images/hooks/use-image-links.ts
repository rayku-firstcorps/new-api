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
  useMutation,
  useQuery,
  useQueryClient,
} from '@tanstack/react-query'

import { getImageLinks, linkImages, unlinkImages } from '../api'
import { addImageLink, removeImageLink } from '../lib/image-links'
import type { ImageLinkMap } from '../types'
import { imageKeys } from './query-keys'

/** Every link that touches `refs` (a map of target ref to its source refs). Needs a session. */
export function useImageLinks(refs: readonly string[], enabled = true) {
  return useQuery({
    queryKey: imageKeys.links(refs),
    queryFn: ({ signal }) => getImageLinks(refs, { signal }),
    enabled: enabled && refs.length > 0,
    staleTime: 30_000,
    placeholderData: keepPreviousData,
    // A canvas still draws its images when the links cannot be read.
    meta: { errorToast: false },
  })
}

type LinkEdit = { fromRef: string; toRef: string }

/**
 * Applies a link edit to every cached link map and returns the previous maps for rollback. A
 * rejected link (`IMAGE_LINK_*`) rolls back and rethrows, so the caller can say which rule broke
 * (`linkErrorOf`).
 */
function useLinkEdit(
  request: (edit: LinkEdit) => Promise<unknown>,
  apply: (map: ImageLinkMap, edit: LinkEdit) => ImageLinkMap
) {
  const client = useQueryClient()
  return useMutation({
    mutationFn: request,
    // The canvas names the broken rule itself.
    meta: { errorToast: false },
    onMutate: async (edit: LinkEdit) => {
      const prefix = [...imageKeys.all, 'links']
      await client.cancelQueries({ queryKey: prefix })
      const snapshot = client.getQueriesData<ImageLinkMap>({ queryKey: prefix })
      for (const [key, map] of snapshot) {
        if (map) client.setQueryData(key, apply(map, edit))
      }
      return snapshot
    },
    onError: (_error, _edit, snapshot) => {
      for (const [key, map] of snapshot ?? []) client.setQueryData(key, map)
    },
    onSettled: () => {
      void client.invalidateQueries({ queryKey: [...imageKeys.all, 'links'] })
      void client.invalidateQueries({ queryKey: imageKeys.library() })
    },
  })
}

/** Binds `fromRef → toRef` (optimistic, rolled back on failure). */
export function useLinkImages() {
  return useLinkEdit(
    (edit) => linkImages(edit.fromRef, edit.toRef),
    (map, edit) => addImageLink(map, edit.fromRef, edit.toRef)
  )
}

/** Unbinds `fromRef → toRef` (optimistic, rolled back on failure). */
export function useUnlinkImages() {
  return useLinkEdit(
    (edit) => unlinkImages(edit.fromRef, edit.toRef),
    (map, edit) => removeImageLink(map, edit.fromRef, edit.toRef)
  )
}
