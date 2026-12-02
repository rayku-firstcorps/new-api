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
import { describe, expect, test } from 'vitest'

import {
  jsonToTagsText,
  jsonToUrlsText,
  tagsToJson,
  urlsToJson,
} from '../lib/form-values'
import { parseImportFile, partitionImportItems } from '../lib/io'
import type { ImageGenTemplateExportItem } from '../types'

function item(
  overrides: Partial<ImageGenTemplateExportItem> = {}
): ImageGenTemplateExportItem {
  return {
    title: 'Lighthouse',
    description: '',
    prompt: 'A lighthouse at dusk',
    image_url: '/image-samples/lighthouse.webp',
    image_urls: [],
    tags: [],
    sort: 0,
    visible: true,
    thumb_url: '',
    width: null,
    height: null,
    model: '',
    ...overrides,
  }
}

describe('form value conversion', () => {
  test('tags and URLs round-trip through the stored JSON strings', () => {
    expect(tagsToJson(' a, ,b ,')).toBe('["a","b"]')
    expect(jsonToTagsText('["a","b"]')).toBe('a, b')
    expect(urlsToJson('/a.webp\n\n/a.webp\n/b.webp')).toBe(
      '["/a.webp","/b.webp"]'
    )
    expect(jsonToUrlsText('["/a.webp","/b.webp"]')).toBe('/a.webp\n/b.webp')
  })

  test('empty or unparsable stored values never throw', () => {
    expect(jsonToTagsText('')).toBe('')
    expect(jsonToUrlsText('')).toBe('')
    expect(jsonToTagsText('not json')).toBe('not json')
    expect(jsonToUrlsText('not json')).toBe('not json')
  })
})

describe('partitionImportItems', () => {
  test('keeps rows whose cover, thumbnail and previews are safe addresses', () => {
    const rows = [
      item(),
      item({
        thumb_url: 'https://cdn.example.com/t.webp',
        image_urls: ['/a.webp'],
      }),
    ]
    expect(partitionImportItems(rows)).toEqual({ valid: rows, rejected: 0 })
  })

  test.each([
    ['cover', { image_url: 'http://example.com/a.webp' }],
    ['empty cover', { image_url: '' }],
    ['thumbnail', { thumb_url: 'javascript:alert(1)' }],
    ['preview', { image_urls: ['/ok.webp', '//evil.example.com/x.webp'] }],
  ])('rejects a row with an unsafe %s and counts it', (_name, overrides) => {
    const good = item({ title: 'Good' })
    const result = partitionImportItems([item(overrides), good])
    expect(result.valid).toEqual([good])
    expect(result.rejected).toBe(1)
  })
})

describe('parseImportFile', () => {
  const file = (name: string, text: string) => new File([text], name)

  test('reads the new media columns from a JSON export', async () => {
    const rows = await parseImportFile(
      file(
        'templates.json',
        JSON.stringify({
          items: [
            {
              title: 'T',
              prompt: 'P',
              image_url: '/a.webp',
              thumb_url: '/a-thumb.webp',
              width: 1024,
              height: 1536,
              model: 'gpt-image-1',
              image_urls: ['/a.webp'],
              tags: ['x'],
              sort: 3,
              visible: false,
            },
          ],
        })
      )
    )
    expect(rows).toEqual([
      {
        title: 'T',
        description: '',
        prompt: 'P',
        image_url: '/a.webp',
        image_urls: ['/a.webp'],
        thumb_url: '/a-thumb.webp',
        width: 1024,
        height: 1536,
        model: 'gpt-image-1',
        tags: ['x'],
        sort: 3,
        visible: false,
      },
    ])
  })

  test('an older export without the media columns still imports', async () => {
    const [row] = await parseImportFile(
      file(
        'old.json',
        JSON.stringify([{ title: 'T', prompt: 'P', image_url: '/a.webp' }])
      )
    )
    expect(row).toMatchObject({
      thumb_url: '',
      width: null,
      height: null,
      model: '',
      visible: true,
    })
  })

  test('sizes that are not positive whole numbers become "not set"', async () => {
    const [row] = await parseImportFile(
      file(
        'bad.json',
        JSON.stringify([
          {
            title: 'T',
            prompt: 'P',
            image_url: '/a.webp',
            width: -4,
            height: 'x',
          },
        ])
      )
    )
    expect(row.width).toBeNull()
    expect(row.height).toBeNull()
  })

  test('rejects unsupported files and malformed JSON', async () => {
    await expect(parseImportFile(file('a.txt', 'x'))).rejects.toThrow()
    await expect(
      parseImportFile(file('a.json', '{"nope":1}'))
    ).rejects.toThrow()
    await expect(parseImportFile(file('a.json', '{'))).rejects.toThrow()
  })
})
