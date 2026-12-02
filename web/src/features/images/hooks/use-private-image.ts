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
import { useEffect, useState } from 'react'

import { fetchImageBlob } from '../api'
import { IMAGE_BLOB_CONCURRENCY, IMAGE_BLOB_STALE_MS } from '../constants'
import { createLimiter } from '../lib/concurrency'
import { imageKeys } from './query-keys'

/** One limiter for the whole page: a long gallery never opens more than a few requests at once. */
const blobLimiter = createLimiter(IMAGE_BLOB_CONCURRENCY)

/**
 * Fetches one private image (`/api/images/{id}/file|thumb`) as an object URL. The URL is created
 * here and revoked when the image goes away or `path` changes: nothing else may create a `blob:`
 * address for an image. `path === null` (or `enabled` false, e.g. not yet scrolled into view)
 * makes no request. A 403 / 404 / network failure ends in `failed`, never in an error toast.
 */
export function usePrivateImage(path: string | null, enabled: boolean) {
  const query = useQuery({
    queryKey: imageKeys.blob(path ?? ''),
    queryFn: ({ signal }) =>
      blobLimiter.run(() => fetchImageBlob(path as string, { signal }), signal),
    enabled: enabled && path !== null,
    staleTime: IMAGE_BLOB_STALE_MS,
    gcTime: IMAGE_BLOB_STALE_MS,
    retry: false,
    meta: { errorToast: false },
  })

  const blob = query.data
  const [object, setObject] = useState<{ blob: Blob; src: string } | null>(null)
  useEffect(() => {
    if (!blob || !blob.type.startsWith('image/')) return
    const src = URL.createObjectURL(blob)
    setObject({ blob, src })
    return () => {
      URL.revokeObjectURL(src)
      setObject(null)
    }
  }, [blob])

  const src = object && object.blob === blob ? object.src : null
  const invalid = blob !== undefined && !blob.type.startsWith('image/')
  return {
    src,
    isLoading: query.isPending && enabled && path !== null,
    isFailed: query.isError || invalid,
  }
}
