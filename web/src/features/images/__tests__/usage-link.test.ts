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

import { galleryImageSearch, mayHaveGalleryImage } from '../lib/usage-link'

const own = {
  logType: 2,
  logUserId: 7,
  viewerId: 7,
  requestPath: '/v1/images/generations',
  requestId: 'req-1',
}

describe('mayHaveGalleryImage', () => {
  it("accepts the viewer's own image generation and edit requests", () => {
    expect(mayHaveGalleryImage(own)).toBe(true)
    expect(
      mayHaveGalleryImage({ ...own, requestPath: '/v1/images/edits' })
    ).toBe(true)
  })

  it('ignores a query string on the request path', () => {
    expect(
      mayHaveGalleryImage({
        ...own,
        requestPath: '/v1/images/generations?foo=bar',
      })
    ).toBe(true)
  })

  it("rejects another user's log, even for an administrator", () => {
    expect(mayHaveGalleryImage({ ...own, logUserId: 8 })).toBe(false)
  })

  it('rejects a viewer that is not signed in', () => {
    expect(mayHaveGalleryImage({ ...own, viewerId: null })).toBe(false)
  })

  it.each([
    '/v1/chat/completions',
    '/v1/images/variations',
    '/v1/images/generations/extra',
    '',
    undefined,
  ])('rejects the request path %s', (requestPath) => {
    expect(mayHaveGalleryImage({ ...own, requestPath })).toBe(false)
  })

  it('rejects logs that are not consumption logs or have no request id', () => {
    expect(mayHaveGalleryImage({ ...own, logType: 1 })).toBe(false)
    expect(mayHaveGalleryImage({ ...own, logType: 5 })).toBe(false)
    expect(mayHaveGalleryImage({ ...own, requestId: '' })).toBe(false)
  })
})

describe('galleryImageSearch', () => {
  it('opens the image on My images by its id only', () => {
    expect(galleryImageSearch('img_abcdefghij0123456789')).toEqual({
      tab: 'mine',
      image: 'img_abcdefghij0123456789',
    })
  })

  it.each([
    'tpl_5',
    'IMG_ABCDEFGHIJ0123456789',
    'img_short',
    '"><script>alert(1)</script>',
    '',
  ])('refuses the value %s', (value) => {
    expect(galleryImageSearch(value)).toBeNull()
  })
})
