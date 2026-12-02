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
  isSafeImageHref,
  parseDimension,
  previewUrlsProblem,
  splitUrlLines,
} from '../lib/validation'

describe('isSafeImageHref', () => {
  test.each([
    '/image-samples/01-lighthouse.webp',
    '/api/images/img_abcdefghijklmnopqrst/file',
    'https://images.example.com/a.webp',
    'https://images.example.com/a b'.replace(' ', '%20'),
  ])('accepts %s', (value) => expect(isSafeImageHref(value)).toBe(true))

  test.each([
    '',
    'http://images.example.com/a.webp',
    '//evil.example.com/a.webp',
    'javascript:alert(1)',
    'data:image/svg+xml;base64,AAAA',
    'blob:https://example.com/123',
    'ftp://example.com/a.webp',
    'images/a.webp',
    '/path\\with\\backslash',
    '/path with space',
    '/path\nnewline',
    '/path\u0000nul',
    'https://user:pass@images.example.com/a.webp',
    'https://',
    `/${'a'.repeat(2048)}`,
  ])('rejects %j', (value) => expect(isSafeImageHref(value)).toBe(false))
})

describe('parseDimension', () => {
  test('an empty field means "not set"', () => {
    expect(parseDimension('')).toBeNull()
    expect(parseDimension('   ')).toBeNull()
  })

  test('accepts whole numbers from 1 to 16384', () => {
    expect(parseDimension('1')).toBe(1)
    expect(parseDimension(' 1536 ')).toBe(1536)
    expect(parseDimension('16384')).toBe(16384)
  })

  test.each(['0', '16385', '-5', '12.5', '1e3', 'abc', '１２', '123456'])(
    'rejects %j',
    (value) => expect(parseDimension(value)).toBeUndefined()
  )
})

describe('preview URL lists', () => {
  test('splitUrlLines trims, drops blank lines and duplicates', () => {
    expect(splitUrlLines(' /a.webp \n\n/b.webp\n/a.webp\n')).toEqual([
      '/a.webp',
      '/b.webp',
    ])
  })

  test('at most four previews, each a safe address', () => {
    expect(previewUrlsProblem('')).toBeNull()
    expect(
      previewUrlsProblem('/a.webp\nhttps://x.example.com/b.webp')
    ).toBeNull()
    expect(previewUrlsProblem('/1\n/2\n/3\n/4\n/5')).toBe('count')
    expect(previewUrlsProblem('/a.webp\nhttp://x.example.com/b.webp')).toBe(
      'url'
    )
  })
})
