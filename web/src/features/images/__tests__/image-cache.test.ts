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
import { describe, expect, it } from 'vitest'

import {
  flattenPages,
  patchImageInPages,
  removeImagesFromPages,
} from '../lib/image-cache'
import type { GeneratedImage, ImagePage } from '../types'

const image = (id: string, favorite = false): GeneratedImage => ({
  id,
  jobId: null,
  createdAt: '2026-01-01T00:00:00.000Z',
  model: 'm',
  prompt: 'p',
  kind: 'generate',
  sourceImageIds: [],
  size: '',
  quality: '',
  width: 1,
  height: 1,
  format: 'png',
  thumbUrl: '',
  url: '',
  bytes: null,
  favorite,
  sample: false,
  quota: null,
  requestId: null,
})

const pages = (): InfiniteData<ImagePage, string | null> => ({
  pageParams: [null, 'c'],
  pages: [
    { images: [image('a'), image('b')], nextCursor: 'c', total: 3 },
    { images: [image('b'), image('c')], nextCursor: null, total: 3 },
  ],
})

describe('patchImageInPages', () => {
  it('patches every copy of the image and leaves the others alone', () => {
    const next = patchImageInPages(pages(), 'b', { favorite: true })
    expect(
      next?.pages
        .flatMap((p) => p.images)
        .filter((i) => i.favorite)
        .map((i) => i.id)
    ).toEqual(['b', 'b'])
    expect(next?.pages[0].images[0].favorite).toBe(false)
  })

  it('returns the same object when the image is not loaded or there is no data', () => {
    const data = pages()
    expect(patchImageInPages(data, 'zzz', { favorite: true })).toBe(data)
    expect(patchImageInPages(undefined, 'a', {})).toBeUndefined()
  })
})

describe('removeImagesFromPages', () => {
  it('removes the images and lowers the total by what was removed', () => {
    const next = removeImagesFromPages(pages(), new Set(['a', 'c']))
    expect(next?.pages.map((p) => p.images.map((i) => i.id))).toEqual([
      ['b'],
      ['b'],
    ])
    expect(next?.pages.every((p) => p.total === 1)).toBe(true)
  })

  it('keeps an unknown total unknown and never goes below zero', () => {
    const data = pages()
    data.pages[0].total = null
    expect(
      removeImagesFromPages(data, new Set(['a']))?.pages[0].total
    ).toBeNull()
    const small = pages()
    small.pages.forEach((p) => (p.total = 1))
    expect(
      removeImagesFromPages(small, new Set(['a', 'b', 'c']))?.pages[0].total
    ).toBe(0)
  })

  it('returns the same object when nothing matches', () => {
    const data = pages()
    expect(removeImagesFromPages(data, new Set(['x']))).toBe(data)
  })
})

describe('flattenPages', () => {
  it('lists every image once, in order, even when a page boundary overlaps', () => {
    expect(flattenPages(pages()).map((i) => i.id)).toEqual(['a', 'b', 'c'])
    expect(flattenPages(undefined)).toEqual([])
  })
})
