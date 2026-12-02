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

import { getImage, getShowcaseImage } from '../api'
import { isModuleUnavailable } from '../lib/errors'
import { isTemplateRef } from '../lib/ids'
import type { GeneratedImage } from '../types'
import { imageKeys } from './query-keys'

export type DetailImageStatus =
  | 'idle'
  | 'loading'
  | 'ready'
  | 'not_found'
  | 'error'

/**
 * The image the popup shows (`?image=`): taken from the list that is already loaded, otherwise
 * fetched on its own (a shared link). A showcase reference needs no session; a private image
 * does, so a visitor who is signed out gets `not_found` without a request. While the session is
 * still resolving the status stays `loading`.
 */
export function useDetailImage(args: {
  imageId: string | null
  images: readonly GeneratedImage[]
  signedIn: boolean
  resolving: boolean
}) {
  const { imageId, images, signedIn, resolving } = args
  const listed = useMemo(
    () => images.find((img) => img.id === imageId) ?? null,
    [images, imageId]
  )
  const ref = imageId ?? ''
  const showcase = isTemplateRef(ref)
  const mayFetch = showcase || signedIn
  const fetched = useQuery({
    queryKey: imageKeys.detail(ref),
    queryFn: ({ signal }) =>
      showcase ? getShowcaseImage(ref, { signal }) : getImage(ref, { signal }),
    enabled: imageId !== null && listed === null && mayFetch,
    staleTime: 30_000,
    retry: false,
    meta: { errorToast: false },
  })

  const image = listed ?? fetched.data ?? null
  let status: DetailImageStatus = 'idle'
  if (imageId !== null) status = 'loading'
  if (image) status = 'ready'
  else if (imageId !== null && !mayFetch && !resolving) status = 'not_found'
  else if (fetched.isError) {
    status = isModuleUnavailable(fetched.error) ? 'not_found' : 'error'
  }
  return { image, status, retry: fetched.refetch }
}
