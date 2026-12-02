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
  displayFileName,
  sniffImageMime,
  validateImageUpload,
} from '../lib/image-upload'

const PNG = Uint8Array.from([
  0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0, 0, 0, 0,
])
const JPEG = Uint8Array.from([
  0xff, 0xd8, 0xff, 0xe0, 0, 0x10, 0x4a, 0x46, 0x49, 0x46, 0, 1,
])
const WEBP = Uint8Array.from([
  0x52, 0x49, 0x46, 0x46, 0x24, 0, 0, 0, 0x57, 0x45, 0x42, 0x50, 0x56, 0x50,
  0x38, 0x20,
])
const text = (s: string) => new TextEncoder().encode(s)

describe('sniffImageMime', () => {
  it('recognises PNG, JPEG and WebP by magic bytes only', () => {
    expect(sniffImageMime(PNG)).toBe('image/png')
    expect(sniffImageMime(JPEG)).toBe('image/jpeg')
    expect(sniffImageMime(WEBP)).toBe('image/webp')
  })

  it('never accepts SVG, GIF, RIFF that is not WebP, text or empty input', () => {
    expect(
      sniffImageMime(text('<svg xmlns="http://www.w3.org/2000/svg"/>'))
    ).toBeNull()
    expect(sniffImageMime(text('<?xml version="1.0"?><svg/>'))).toBeNull()
    expect(sniffImageMime(text('GIF89a......'))).toBeNull()
    expect(sniffImageMime(text('RIFF....WAVEfmt '))).toBeNull()
    expect(sniffImageMime(text('RIFF....WEB'))).toBeNull()
    expect(sniffImageMime(new Uint8Array())).toBeNull()
  })

  it('rejects a truncated PNG signature', () => {
    expect(sniffImageMime(PNG.subarray(0, 4))).toBeNull()
  })
})

describe('validateImageUpload', () => {
  it('checks the type first, then the size', () => {
    expect(
      validateImageUpload({ head: PNG, bytes: 100, maxBytes: 100 })
    ).toEqual({
      ok: true,
      mime: 'image/png',
    })
    expect(
      validateImageUpload({ head: PNG, bytes: 101, maxBytes: 100 })
    ).toEqual({
      ok: false,
      error: 'source_too_large',
    })
    expect(
      validateImageUpload({ head: text('<svg/>'), bytes: 1000, maxBytes: 100 })
    ).toEqual({
      ok: false,
      error: 'source_type',
    })
  })

  it('rejects an empty file', () => {
    expect(validateImageUpload({ head: PNG, bytes: 0, maxBytes: 100 })).toEqual(
      {
        ok: false,
        error: 'source_type',
      }
    )
  })
})

describe('displayFileName', () => {
  it('keeps a short clean name', () => {
    expect(displayFileName('photo.png')).toBe('photo.png')
  })

  it('removes control and bidi-override characters and collapses whitespace', () => {
    expect(displayFileName('a‮b\u0000c   d\n.png')).toBe('a b c d .png')
  })

  it('shortens long names in the middle and keeps the extension visible', () => {
    const name = `${'x'.repeat(80)}.png`
    const out = displayFileName(name, 40)
    expect([...out].length).toBeLessThanOrEqual(40)
    expect(out.endsWith('.png')).toBe(true)
    expect(out).toContain('…')
  })
})
