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
  classifyImageSrc,
  imageFileName,
  isAllowedImageUrl,
  privateImagePath,
} from '../lib/image-url'

const HOSTS = ['cdn.example.com']
const ID = 'img_abcdefghij0123456789'

describe('classifyImageSrc', () => {
  it('treats same-site showcase files as direct', () => {
    expect(
      classifyImageSrc('/image-samples/01-lighthouse-dusk.webp', HOSTS)
    ).toBe('direct')
    expect(
      classifyImageSrc('/image-samples/01-lighthouse-dusk-thumb.webp', HOSTS)
    ).toBe('direct')
  })

  it('treats our own private files as private (fetched as blobs)', () => {
    expect(classifyImageSrc(`/api/images/${ID}/file`, HOSTS)).toBe('private')
    expect(classifyImageSrc(`/api/images/${ID}/thumb`, HOSTS)).toBe('private')
  })

  it('allows https only on exactly an allow-listed host', () => {
    expect(classifyImageSrc('https://cdn.example.com/a.webp', HOSTS)).toBe(
      'direct'
    )
    expect(classifyImageSrc('https://CDN.EXAMPLE.COM/a.webp', HOSTS)).toBe(
      'direct'
    )
    for (const bad of [
      'http://cdn.example.com/a.webp',
      'https://cdn.example.com.evil.test/a.webp',
      'https://evil.test/cdn.example.com/a.webp',
      'https://user:pw@cdn.example.com/a.webp',
      'https://cdn.example.com:8443/a.webp',
      '//cdn.example.com/a.webp',
    ]) {
      expect(classifyImageSrc(bad, HOSTS), bad).toBe('blocked')
    }
    expect(classifyImageSrc('https://cdn.example.com/a.webp', [])).toBe(
      'blocked'
    )
  })

  it('blocks scripts, data and blob addresses, other paths and malformed input', () => {
    for (const bad of [
      'javascript:alert(1)',
      'data:image/svg+xml;base64,PHN2Zz48L3N2Zz4=',
      'blob:https://x.test/1234',
      '/image-samples/../secret.webp',
      '/image-samples/a.png',
      '/image-samples/A.webp',
      `/api/images/${ID}/file?download=1`,
      `/api/images/${ID}/other`,
      '/api/images/IMG_ABCDEFGHIJ0123456789/file',
      '/api/images/img_short/file',
      '/api/users/self',
      '/image-samples\\a.webp',
      '/image-samples/a b.webp',
      '/image-samples/a.webp\n',
      '',
      '   ',
    ]) {
      expect(classifyImageSrc(bad, HOSTS), JSON.stringify(bad)).toBe('blocked')
    }
    expect(classifyImageSrc(undefined, HOSTS)).toBe('blocked')
    expect(classifyImageSrc(42, HOSTS)).toBe('blocked')
  })

  it('isAllowedImageUrl is true for direct and private only', () => {
    expect(isAllowedImageUrl(`/api/images/${ID}/thumb`, HOSTS)).toBe(true)
    expect(isAllowedImageUrl('/image-samples/a.webp', HOSTS)).toBe(true)
    expect(isAllowedImageUrl('http://cdn.example.com/a.webp', HOSTS)).toBe(
      false
    )
  })
})

describe('privateImagePath', () => {
  it('builds the file and thumbnail path of a valid user image id only', () => {
    expect(privateImagePath(ID, 'file')).toBe(`/api/images/${ID}/file`)
    expect(privateImagePath(ID, 'thumb')).toBe(`/api/images/${ID}/thumb`)
    expect(privateImagePath('tpl_3', 'file')).toBeNull()
    expect(privateImagePath('../etc/passwd', 'file')).toBeNull()
  })
})

describe('imageFileName', () => {
  it('has only the id and a whitelisted extension, never the prompt', () => {
    expect(imageFileName({ id: ID, format: 'webp' })).toBe(`image-${ID}.webp`)
    expect(imageFileName({ id: ID, format: 'svg' as 'png' })).toBe(
      `image-${ID}.png`
    )
    expect(imageFileName({ id: '../../x<script>', format: 'png' })).toBe(
      'image-xscript.png'
    )
  })
})
