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
import { useNavigate, useRouterState } from '@tanstack/react-router'
import { useCallback, useEffect, useMemo } from 'react'

import { IMAGES_PATHS } from '../constants'
import {
  hasInvalidImageParam,
  queryFromSearch,
  searchFromQuery,
  type GallerySearch,
} from '../lib/search'
import type { ImageQuery } from '../types'

/**
 * The gallery's URL state: the validated search as an `ImageQuery`, and the ways to change it.
 * Filters and tabs replace the history entry (no new entry per keystroke); opening an image
 * pushes one, so Back closes the popup. A malformed `?image=` is dropped from the address bar
 * once. The URL only ever carries ids and filters; `q` is the one free text in it.
 */
export function useGalleryQuery(search: GallerySearch) {
  const navigate = useNavigate()
  const searchStr = useRouterState({ select: (s) => s.location.searchStr })
  const query = useMemo<ImageQuery>(() => queryFromSearch(search), [search])

  const apply = useCallback(
    (next: ImageQuery, replace: boolean) => {
      void navigate({
        to: IMAGES_PATHS.gallery,
        search: searchFromQuery(next),
        replace,
      })
    },
    [navigate]
  )

  const update = useCallback(
    (patch: Partial<ImageQuery>) => apply({ ...query, ...patch }, true),
    [apply, query]
  )
  const openImage = useCallback(
    (id: string) => apply({ ...query, image: id }, false),
    [apply, query]
  )
  const showImage = useCallback(
    (id: string) => apply({ ...query, image: id }, true),
    [apply, query]
  )
  const closeImage = useCallback(
    () => apply({ ...query, image: null }, true),
    [apply, query]
  )

  const invalidImageParam = hasInvalidImageParam(searchStr)
  useEffect(() => {
    if (invalidImageParam) apply(query, true)
  }, [invalidImageParam, apply, query])

  return { query, update, openImage, showImage, closeImage }
}
