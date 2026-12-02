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
import { describe, expect, it } from 'vitest'

import {
  DEFAULT_IMAGE_QUERY,
  activeImageFilterCount,
  buildImageListParams,
  chunkIds,
  clampImageLimit,
  clearImageFilters,
  dropImages,
  formatElapsed,
  galleryLibraryQuery,
  getImageChips,
  imageListQuery,
  mergeFirstPage,
  nextFocusId,
  promptSnippet,
  rangeForPreset,
  rangePresetOf,
  removeImageChip,
  withoutUploads,
} from '../lib/image-gallery'
import type { GeneratedImage, ImageQuery } from '../types'

const image = (
  id: string,
  createdAt: string,
  favorite = false
): GeneratedImage => ({
  id,
  jobId: null,
  createdAt,
  model: 'm',
  prompt: 'p',
  kind: 'generate',
  sourceImageIds: [],
  size: '1024x1024',
  quality: 'standard',
  width: 1024,
  height: 1024,
  format: 'png',
  thumbUrl: '',
  url: '',
  bytes: null,
  favorite,
  sample: false,
  quota: null,
  requestId: null,
})

describe('promptSnippet', () => {
  it('collapses whitespace and cuts by code points, never in half a surrogate pair', () => {
    expect(promptSnippet('  a \n\n b\t c ', 80)).toBe('a b c')
    expect(promptSnippet('😀😀😀', 2)).toBe('😀😀')
    expect(promptSnippet('short', 80)).toBe('short')
  })
})

describe('formatElapsed', () => {
  it('formats seconds and minutes and survives bad input', () => {
    expect(formatElapsed(7_400)).toBe('7s')
    expect(formatElapsed(65_000)).toBe('1m 05s')
    expect(formatElapsed(-5)).toBe('0s')
    expect(formatElapsed(Number.NaN)).toBe('0s')
  })
})

describe('list helpers', () => {
  it('dropImages removes only the given ids', () => {
    const list = [
      image('a', '2026-01-01T00:00:00Z'),
      image('b', '2026-01-02T00:00:00Z'),
    ]
    expect(dropImages(list, new Set(['a'])).map((i) => i.id)).toEqual(['b'])
  })

  it('chunkIds splits into chunks of at most the size', () => {
    expect(chunkIds(['a', 'b', 'c', 'd', 'e'], 2)).toEqual([
      ['a', 'b'],
      ['c', 'd'],
      ['e'],
    ])
    expect(chunkIds([], 100)).toEqual([])
    expect(chunkIds(['a', 'b'], 0)).toEqual([['a'], ['b']])
  })

  it('mergeFirstPage lets fresh copies win and keeps images loaded further down', () => {
    const old = image('a', '2026-01-01T00:00:00Z', false)
    const down = image('z', '2025-12-01T00:00:00Z')
    const fresh = image('a', '2026-01-01T00:00:00Z', true)
    const newer = image('n', '2026-02-01T00:00:00Z')
    const merged = mergeFirstPage([old, down], [newer, fresh], 'newest')
    expect(merged.map((i) => i.id)).toEqual(['n', 'a', 'z'])
    expect(merged.find((i) => i.id === 'a')?.favorite).toBe(true)
  })
})

describe('nextFocusId', () => {
  const order = ['a', 'b', 'c', 'd']
  it('prefers the next remaining card, then the previous one, then null', () => {
    expect(nextFocusId(order, new Set(['b']))).toBe('c')
    expect(nextFocusId(order, new Set(['b', 'c']))).toBe('d')
    expect(nextFocusId(order, new Set(['c', 'd']))).toBe('b')
    expect(nextFocusId(order, new Set(order))).toBeNull()
    expect(nextFocusId(order, new Set(['x']))).toBeNull()
  })
})

describe('filter chips', () => {
  const query: ImageQuery = {
    ...DEFAULT_IMAGE_QUERY,
    q: ' sea ',
    model: 'gpt-image-2',
    kind: 'edit',
    favoritesOnly: true,
    from: '2026-01-01',
    to: '2026-01-31',
    sort: 'oldest',
    image: 'img_abcdefghij0123456789',
    scope: 'mine',
  }

  it('lists the active filters in display order, without sort, image and tab', () => {
    expect(getImageChips(query).map((c) => c.kind)).toEqual([
      'q',
      'model',
      'type',
      'favorites',
      'range',
    ])
    expect(activeImageFilterCount(query)).toBe(5)
    expect(activeImageFilterCount(DEFAULT_IMAGE_QUERY)).toBe(0)
  })

  it('removes one chip at a time', () => {
    const chips = getImageChips(query)
    let next = query
    for (const chip of chips) next = removeImageChip(next, chip)
    expect(getImageChips(next)).toEqual([])
    expect(next.sort).toBe('oldest')
    expect(next.scope).toBe('mine')
  })

  it('clearImageFilters keeps the sort order, the open image and the tab', () => {
    const cleared = clearImageFilters(query)
    expect(getImageChips(cleared)).toEqual([])
    expect(cleared).toMatchObject({
      sort: 'oldest',
      image: query.image,
      scope: 'mine',
    })
  })

  it('imageListQuery ignores the open image', () => {
    expect(imageListQuery(query).image).toBeNull()
    expect(imageListQuery(DEFAULT_IMAGE_QUERY)).toBe(DEFAULT_IMAGE_QUERY)
  })
})

describe('buildImageListParams', () => {
  it('leaves empty filters out', () => {
    expect(buildImageListParams(DEFAULT_IMAGE_QUERY)).toEqual({
      sort: 'newest',
      limit: 40,
    })
  })

  it('maps every filter to the server parameters, a date range covering whole UTC days', () => {
    const params = buildImageListParams(
      {
        ...DEFAULT_IMAGE_QUERY,
        q: ' sea ',
        model: 'gpt-image-2',
        kind: 'upload',
        favoritesOnly: true,
        from: '2026-01-01',
        to: '2026-01-02',
        sort: 'oldest',
      },
      { cursor: 'abc', limit: 20 }
    )
    expect(params).toEqual({
      q: 'sea',
      favorite: true,
      model: 'gpt-image-2',
      kind: 'upload',
      from: Date.UTC(2026, 0, 1) / 1000,
      to: Date.UTC(2026, 0, 3) / 1000 - 1,
      sort: 'oldest',
      cursor: 'abc',
      limit: 20,
    })
  })

  it('drops a reversed or half-open range and caps the search text and page size', () => {
    const reversed = buildImageListParams({
      ...DEFAULT_IMAGE_QUERY,
      from: '2026-02-01',
      to: '2026-01-01',
    })
    expect(reversed.from).toBeUndefined()
    expect(
      buildImageListParams({ ...DEFAULT_IMAGE_QUERY, from: '2026-01-01' }).to
    ).toBeUndefined()
    expect(
      buildImageListParams({ ...DEFAULT_IMAGE_QUERY, q: 'x'.repeat(500) }).q
    ).toHaveLength(200)
    expect(clampImageLimit(9999)).toBe(60)
    expect(clampImageLimit(0)).toBe(1)
    expect(clampImageLimit(Number.NaN)).toBe(40)
    expect(clampImageLimit(undefined)).toBe(40)
  })
})

describe('time range presets', () => {
  const NOW = Date.UTC(2026, 11, 2, 15, 30)

  it('makes "last 7 days" today and the six days before, in UTC', () => {
    expect(rangeForPreset('7d', NOW)).toEqual({
      from: '2026-11-26',
      to: '2026-12-02',
    })
    expect(rangeForPreset('30d', NOW)).toEqual({
      from: '2026-11-03',
      to: '2026-12-02',
    })
    expect(rangeForPreset('all', NOW)).toEqual({ from: null, to: null })
  })

  it('recognises a preset range and calls any other range custom', () => {
    expect(rangePresetOf({ from: null, to: null }, NOW)).toBe('all')
    expect(rangePresetOf(rangeForPreset('30d', NOW), NOW)).toBe('30d')
    expect(rangePresetOf({ from: '2026-01-01', to: '2026-01-31' }, NOW)).toBe(
      'custom'
    )
  })

  it('crosses a month and a year boundary', () => {
    const newYear = Date.UTC(2026, 0, 3, 1)
    expect(rangeForPreset('7d', newYear)).toEqual({
      from: '2025-12-28',
      to: '2026-01-03',
    })
  })
})

describe('gallery scoping', () => {
  it('leaves uploaded source images out of My images', () => {
    const list = [
      image('img_aaaaaaaaaaaaaaaaaaaa', '2026-01-01T00:00:00.000Z'),
      {
        ...image('img_bbbbbbbbbbbbbbbbbbbb', '2026-01-01T00:00:00.000Z'),
        kind: 'upload' as const,
      },
    ]
    expect(withoutUploads(list).map((i) => i.id)).toEqual([
      'img_aaaaaaaaaaaaaaaaaaaa',
    ])
  })

  it('keeps the showcase to the search text and drops an upload filter from My images', () => {
    const noisy: ImageQuery = {
      ...DEFAULT_IMAGE_QUERY,
      q: 'kite',
      model: 'm',
      favoritesOnly: true,
      image: 'img_aaaaaaaaaaaaaaaaaaaa',
    }
    expect(galleryLibraryQuery({ ...noisy, scope: 'showcase' })).toEqual({
      ...DEFAULT_IMAGE_QUERY,
      q: 'kite',
      scope: 'showcase',
    })
    expect(
      galleryLibraryQuery({ ...noisy, scope: 'mine', kind: 'upload' })
    ).toEqual({ ...noisy, scope: 'mine', kind: null, image: null })
  })
})
