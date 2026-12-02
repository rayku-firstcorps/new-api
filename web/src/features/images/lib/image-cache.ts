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
import type { InfiniteData } from '@tanstack/react-query'

import type { GeneratedImage, ImagePage } from '../types'

/**
 * Pure helpers that edit cached library pages in place (optimistic favourite, delete), so the
 * cards never jump while a request is in flight.
 */

type Pages = InfiniteData<ImagePage, unknown>

/** The pages with `patch` applied to the image `id`; the same object when it is not there. */
export function patchImageInPages(
  data: Pages | undefined,
  id: string,
  patch: Partial<GeneratedImage>
): Pages | undefined {
  if (!data) return data
  let changed = false
  const pages = data.pages.map((page) => {
    if (!page.images.some((img) => img.id === id)) return page
    changed = true
    return {
      ...page,
      images: page.images.map((img) =>
        img.id === id ? { ...img, ...patch } : img
      ),
    }
  })
  return changed ? { ...data, pages } : data
}

/** The pages without the images in `ids`; the same object when none is there. */
export function removeImagesFromPages(
  data: Pages | undefined,
  ids: ReadonlySet<string>
): Pages | undefined {
  if (!data) return data
  let removed = 0
  const pages = data.pages.map((page) => {
    const images = page.images.filter((img) => !ids.has(img.id))
    removed += page.images.length - images.length
    return images.length === page.images.length ? page : { ...page, images }
  })
  if (removed === 0) return data
  return {
    ...data,
    pages: pages.map((page) => ({
      ...page,
      total: page.total === null ? null : Math.max(0, page.total - removed),
    })),
  }
}

/** Every image of every loaded page, in order, without repeats (a page boundary can overlap). */
export function flattenPages(data: Pages | undefined): GeneratedImage[] {
  const seen = new Set<string>()
  const out: GeneratedImage[] = []
  for (const page of data?.pages ?? []) {
    for (const img of page.images) {
      if (seen.has(img.id)) continue
      seen.add(img.id)
      out.push(img)
    }
  }
  return out
}
