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

import { DEFAULT_IMAGE_QUERY } from '../lib/image-gallery'
import {
  hasImageIntentParams,
  imageIntentHref,
  imageIntentSearch,
  parseImageIntent,
} from '../lib/image-intents'
import {
  gallerySearchSchema,
  hasInvalidImageParam,
  queryFromSearch,
  searchFromQuery,
  studioSearchSchema,
} from '../lib/search'

const ID = 'img_abcdefghij0123456789'
const ID2 = 'img_0123456789abcdefghij'

describe('parseImageIntent', () => {
  it('reads edit and use with a valid image or showcase reference', () => {
    expect(parseImageIntent({ edit: ID })).toEqual({ kind: 'edit', id: ID })
    expect(parseImageIntent({ use: ID })).toEqual({ kind: 'use', id: ID })
    expect(parseImageIntent({ use: 'tpl_12' })).toEqual({
      kind: 'use',
      id: 'tpl_12',
    })
  })

  it('lets edit win and falls through to a valid second intent', () => {
    expect(parseImageIntent({ use: ID2, edit: ID })).toEqual({
      kind: 'edit',
      id: ID,
    })
    expect(parseImageIntent({ edit: 'nope', use: ID })).toEqual({
      kind: 'use',
      id: ID,
    })
  })

  it('ignores hostile and malformed values', () => {
    for (const bad of [
      '',
      'img_short',
      `${ID}x`,
      ` ${ID}`,
      `IMG_${ID.slice(4).toUpperCase()}`,
      'tpl_0',
      'tpl_01',
      'tpl_12345678901',
      '<script>alert(1)</script>',
      '../../etc/passwd',
      'javascript:alert(1)',
      'A watercolor lighthouse',
      `https://evil.example/${ID}`,
    ]) {
      expect(parseImageIntent({ edit: bad }), bad).toBeNull()
    }
    expect(parseImageIntent({ edit: [ID] })).toBeNull()
    expect(parseImageIntent({ edit: 7 })).toBeNull()
    expect(parseImageIntent({})).toBeNull()
  })
})

describe('hasImageIntentParams', () => {
  it('is true for any value of an intent key, valid or not', () => {
    expect(hasImageIntentParams({ edit: '' })).toBe(true)
    expect(hasImageIntentParams({ use: ID })).toBe(true)
    expect(hasImageIntentParams({})).toBe(false)
  })
})

describe('imageIntentHref / imageIntentSearch', () => {
  it('builds same-site links from a valid reference only', () => {
    expect(imageIntentHref('edit', ID)).toBe(`/images?edit=${ID}`)
    expect(imageIntentHref('use', 'tpl_3')).toBe('/images?use=tpl_3')
    expect(imageIntentSearch('edit', ID)).toEqual({ edit: ID })
    for (const bad of ['img_x&use=1', '//evil.example', '', 'tpl_x']) {
      expect(imageIntentHref('edit', bad), bad).toBeNull()
      expect(imageIntentSearch('use', bad), bad).toBeNull()
    }
  })

  it('round-trips through the route search schema', () => {
    const search = studioSearchSchema.parse(imageIntentSearch('edit', ID))
    expect(parseImageIntent(search)).toEqual({ kind: 'edit', id: ID })
  })
})

describe('studioSearchSchema', () => {
  it('drops invalid values instead of failing the route', () => {
    expect(
      studioSearchSchema.parse({ image: 'x', edit: '<x>', use: ID })
    ).toEqual({ image: undefined, edit: undefined, use: ID })
    expect(studioSearchSchema.parse({ edit: { a: 1 }, use: ['a'] })).toEqual({
      image: undefined,
      edit: undefined,
      use: undefined,
    })
  })
})

describe('gallerySearchSchema', () => {
  it('accepts every valid parameter', () => {
    expect(
      gallerySearchSchema.parse({
        tab: 'mine',
        image: ID,
        q: ' lighthouse ',
        model: 'gpt-image-2',
        kind: 'edit',
        fav: true,
        from: '2026-01-01',
        to: '2026-02-01',
        sort: 'oldest',
      })
    ).toEqual({
      tab: 'mine',
      image: ID,
      q: 'lighthouse',
      model: 'gpt-image-2',
      kind: 'edit',
      fav: true,
      from: '2026-01-01',
      to: '2026-02-01',
      sort: 'oldest',
    })
  })

  it('drops invalid values: unknown tab, kind, model, dates and ids', () => {
    const parsed = gallerySearchSchema.parse({
      tab: 'all',
      image: 'nope',
      kind: 'upscale',
      model: '<b>',
      fav: 'yes',
      from: '2026-02-30',
      to: '01/02/2026',
      sort: 'random',
    })
    expect(Object.values(parsed).every((v) => v === undefined)).toBe(true)
  })

  it('keeps a numeric-looking search text (the router parses 2024 as a number)', () => {
    expect(gallerySearchSchema.parse({ q: 2024 }).q).toBe('2024')
  })

  it('cuts the search text to 200 characters and drops blank text', () => {
    expect(gallerySearchSchema.parse({ q: 'a'.repeat(500) }).q).toHaveLength(
      200
    )
    expect(gallerySearchSchema.parse({ q: '   ' }).q).toBeUndefined()
  })
})

describe('queryFromSearch / searchFromQuery', () => {
  it('maps the defaults to an empty search and back', () => {
    const search = searchFromQuery(DEFAULT_IMAGE_QUERY)
    expect(Object.values(search).every((v) => v === undefined)).toBe(true)
    expect(queryFromSearch(gallerySearchSchema.parse(search))).toEqual(
      DEFAULT_IMAGE_QUERY
    )
  })

  it('round-trips a full query', () => {
    const query = {
      ...DEFAULT_IMAGE_QUERY,
      q: 'lighthouse',
      model: 'gpt-image-2',
      kind: 'generate' as const,
      favoritesOnly: true,
      from: '2026-01-01',
      to: '2026-02-01',
      sort: 'oldest' as const,
      image: ID,
      scope: 'mine' as const,
    }
    expect(
      queryFromSearch(gallerySearchSchema.parse(searchFromQuery(query)))
    ).toEqual(query)
  })

  it('ignores a date range that has one end or is reversed', () => {
    expect(queryFromSearch({ from: '2026-01-01' })).toMatchObject({
      from: null,
      to: null,
    })
    expect(
      queryFromSearch({ from: '2026-03-01', to: '2026-01-01' })
    ).toMatchObject({
      from: null,
      to: null,
    })
  })
})

describe('hasInvalidImageParam', () => {
  it('is false without an image parameter and for a valid reference', () => {
    expect(hasInvalidImageParam('')).toBe(false)
    expect(hasInvalidImageParam('?tab=mine')).toBe(false)
    expect(hasInvalidImageParam(`?image=${ID}`)).toBe(false)
    expect(hasInvalidImageParam('?image=tpl_12')).toBe(false)
  })

  it('is true for a malformed, empty or repeated image parameter', () => {
    expect(hasInvalidImageParam('?image=nope')).toBe(true)
    expect(hasInvalidImageParam('?image=%3Cscript%3E')).toBe(true)
    expect(hasInvalidImageParam('?image=')).toBe(true)
    expect(hasInvalidImageParam(`?image=${ID}&image=${ID2}`)).toBe(true)
    expect(hasInvalidImageParam(`?image=${ID.toUpperCase()}`)).toBe(true)
  })
})
