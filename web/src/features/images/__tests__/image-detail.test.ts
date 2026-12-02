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
  buildImageCurl,
  detailList,
  imageNeighbours,
  linkedSources,
  reusePatch,
  sameJobImages,
} from '../lib/image-detail'
import type { GeneratedImage } from '../types'

const img = (
  id: string,
  over: Partial<GeneratedImage> = {}
): GeneratedImage => ({
  id,
  jobId: null,
  createdAt: '2026-01-01T00:00:00.000Z',
  model: 'gpt-image-2',
  prompt: 'A watercolor lighthouse',
  kind: 'generate',
  sourceImageIds: [],
  size: '1536x1024',
  quality: 'hd',
  width: 1536,
  height: 1024,
  format: 'png',
  thumbUrl: '',
  url: '',
  bytes: null,
  favorite: false,
  sample: false,
  quota: null,
  requestId: null,
  ...over,
})

describe('imageNeighbours', () => {
  const list = [{ id: 'a' }, { id: 'b' }, { id: 'c' }]
  it('gives the position and the previous and next ids, without wrapping', () => {
    expect(imageNeighbours(list, 'b')).toEqual({
      position: 2,
      total: 3,
      prevId: 'a',
      nextId: 'c',
    })
    expect(imageNeighbours(list, 'a').prevId).toBeNull()
    expect(imageNeighbours(list, 'c').nextId).toBeNull()
  })
  it('reports an image that is not in the list', () => {
    expect(imageNeighbours(list, 'x')).toEqual({
      position: null,
      total: 3,
      prevId: null,
      nextId: null,
    })
  })
})

describe('detailList', () => {
  const gallery = [{ id: 'g1' }, { id: 'g2' }]
  const canvas = [{ id: 'c1' }]
  it('walks the list the dialog was opened from', () => {
    expect(detailList('gallery', 'g1', gallery, canvas)).toBe(gallery)
    expect(detailList('canvas', 'c1', gallery, canvas)).toBe(canvas)
  })
  it('switches to the other list when the id is only there', () => {
    expect(detailList('gallery', 'c1', gallery, canvas)).toBe(canvas)
    expect(detailList('canvas', 'g2', gallery, canvas)).toBe(gallery)
  })
  it('falls back to the origin list for an unknown id or none', () => {
    expect(detailList('gallery', 'zz', gallery, canvas)).toBe(gallery)
    expect(detailList('canvas', null, gallery, canvas)).toBe(canvas)
  })
})

describe('sameJobImages', () => {
  it('returns the images of the same job in creation order, or nothing for a single image', () => {
    const a = img('a', {
      jobId: 'job_1',
      createdAt: '2026-01-01T00:00:02.000Z',
    })
    const b = img('b', {
      jobId: 'job_1',
      createdAt: '2026-01-01T00:00:01.000Z',
    })
    const c = img('c', { jobId: 'job_2' })
    expect(sameJobImages([a, b, c], a).map((i) => i.id)).toEqual(['b', 'a'])
    expect(sameJobImages([a, b, c], c)).toEqual([])
    expect(sameJobImages([img('d')], img('d'))).toEqual([])
  })
})

describe('buildImageCurl', () => {
  const input = {
    baseUrl: 'https://api.example.com/',
    apiKeyPlaceholder: '$API_KEY',
    model: 'gpt-image-2',
    size: '1024x1024',
    quality: 'hd',
    count: 2,
    prompt: 'A red kite',
  }

  it('builds an OpenAI-protocol request with a placeholder key and no response_format', () => {
    const curl = buildImageCurl(input)
    expect(curl).toContain('curl https://api.example.com/v1/images/generations')
    expect(curl).toContain('Authorization: Bearer $API_KEY')
    expect(curl).toContain('"model": "gpt-image-2"')
    expect(curl).toContain('"n": 2')
    expect(curl).toContain('"size": "1024x1024"')
    expect(curl).toContain('"quality": "hd"')
    expect(curl).not.toContain('response_format')
  })

  it('does not double a trailing /v1 and leaves out an empty size or quality', () => {
    const curl = buildImageCurl({
      ...input,
      baseUrl: 'https://api.example.com/v1',
      size: '',
      quality: '',
    })
    expect(curl).toContain('https://api.example.com/v1/images/generations')
    expect(curl).not.toContain('/v1/v1')
    expect(curl).not.toContain('"size"')
    expect(curl).not.toContain('"quality"')
  })

  it('clamps n to a whole number of at least 1', () => {
    expect(buildImageCurl({ ...input, count: 0 })).toContain('"n": 1')
    expect(buildImageCurl({ ...input, count: 2.9 })).toContain('"n": 2')
    expect(buildImageCurl({ ...input, count: Number.NaN })).toContain('"n": 1')
  })

  it('escapes a single quote so the example prompt cannot break out of the shell string', () => {
    const curl = buildImageCurl({ ...input, prompt: `it's` })
    expect(curl).toContain(`it'\\''s`)
  })
})

describe('linkedSources', () => {
  it('lists unique sources in order, marks the loaded ones and counts the hidden', () => {
    const sources = Array.from({ length: 10 }, (_, i) => `s${i}`)
    const result = linkedSources({ sourceImageIds: [...sources, 's0'] }, [
      { id: 's1' },
    ])
    expect(result.items).toHaveLength(8)
    expect(result.items[1]).toEqual({ id: 's1', loaded: true })
    expect(result.items[0]).toEqual({ id: 's0', loaded: false })
    expect(result.hidden).toBe(2)
  })
  it('is empty for a plain generation', () => {
    expect(linkedSources({ sourceImageIds: [] }, [])).toEqual({
      items: [],
      hidden: 0,
    })
  })
})

describe('reusePatch', () => {
  it('reuses the whole recipe of an own image with one image', () => {
    expect(reusePatch(img('a'))).toEqual({
      prompt: 'A watercolor lighthouse',
      model: 'gpt-image-2',
      size: '1536x1024',
      quality: 'hd',
      count: 1,
    })
  })
  it('reuses only the prompt of a showcase image', () => {
    expect(reusePatch(img('tpl_1', { sample: true }))).toEqual({
      prompt: 'A watercolor lighthouse',
    })
  })
})
