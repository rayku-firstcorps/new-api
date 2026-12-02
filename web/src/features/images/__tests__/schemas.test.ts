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
  canvasAddedItemsSchema,
  canvasDeletedSchema,
  canvasListSchema,
  canvasSchema,
  canvasSummaryEnvelopeSchema,
  configSchema,
  imagePageSchema,
  jobListSchema,
  imageSchema,
  jobSchema,
  linkListSchema,
  linkResultSchema,
  templatePageSchema,
} from '../lib/schemas'

const ID = 'img_abcdefghij0123456789'
const ID2 = 'img_0123456789abcdefghij'
const JOB = 'job_abcdefghij0123456789'
const CNV = 'cnv_abcdefghij0123456789'
const T = 1_780_000_000

const wireImage = (over: Record<string, unknown> = {}) => ({
  public_id: ID,
  kind: 'edit',
  prompt: 'A red kite',
  model: 'gpt-image-2',
  size: '1024x1024',
  quality: 'hd',
  width: 1024,
  height: 1536,
  format: 'webp',
  favorite: true,
  request_id: 'req-1',
  quota: 5000,
  source_refs: [ID2, ID2, ID],
  file_url: `/api/images/${ID}/file`,
  thumb_url: `/api/images/${ID}/thumb`,
  created_at: T,
  ...over,
})

describe('imageSchema', () => {
  it('maps the server view to the domain type', () => {
    expect(imageSchema.parse(wireImage())).toEqual({
      id: ID,
      jobId: null,
      createdAt: new Date(T * 1000).toISOString(),
      model: 'gpt-image-2',
      prompt: 'A red kite',
      kind: 'edit',
      // Duplicates and a link to itself are dropped.
      sourceImageIds: [ID2],
      size: '1024x1024',
      quality: 'hd',
      width: 1024,
      height: 1536,
      format: 'webp',
      thumbUrl: `/api/images/${ID}/thumb`,
      url: `/api/images/${ID}/file`,
      bytes: null,
      favorite: true,
      sample: false,
      quota: 5000,
      requestId: 'req-1',
    })
  })

  it('derives the private file paths when the server sends no address', () => {
    const parsed = imageSchema.parse(
      wireImage({ file_url: undefined, thumb_url: undefined })
    )
    expect(parsed.url).toBe(`/api/images/${ID}/file`)
    expect(parsed.thumbUrl).toBe(`/api/images/${ID}/thumb`)
  })

  it('keeps a missing quota as null, never 0, and an empty request id as none', () => {
    expect(imageSchema.parse(wireImage({ quota: undefined })).quota).toBeNull()
    expect(imageSchema.parse(wireImage({ quota: null })).quota).toBeNull()
    expect(
      imageSchema.parse(wireImage({ request_id: '' })).requestId
    ).toBeNull()
  })

  it('uses safe defaults for odd optional fields', () => {
    const parsed = imageSchema.parse(
      wireImage({
        kind: 'weird',
        format: 'svg',
        width: -4,
        height: 'x',
        source_refs: 'no',
      })
    )
    expect(parsed).toMatchObject({
      kind: 'generate',
      format: 'webp',
      width: 1024,
      height: 1024,
      sourceImageIds: [],
    })
  })

  it('rejects a bad id or a missing time', () => {
    for (const bad of ['img_UPPER', '../../x', 'tpl_0', 'tpl_01']) {
      expect(
        imageSchema.safeParse(wireImage({ public_id: bad })).success,
        bad
      ).toBe(false)
    }
    expect(
      imageSchema.safeParse(wireImage({ created_at: undefined })).success
    ).toBe(false)
  })

  it('maps a showcase view to a sample with the format of its own file', () => {
    const parsed = imageSchema.parse(
      wireImage({
        public_id: 'tpl_7',
        kind: 'showcase',
        format: '',
        width: 0,
        height: 0,
        file_url: '/image-samples/a.webp',
        thumb_url: '/image-samples/a-thumb.webp',
        source_refs: [],
      })
    )
    expect(parsed).toMatchObject({
      id: 'tpl_7',
      kind: 'generate',
      sample: true,
      format: 'webp',
      width: 1024,
      height: 1024,
      url: '/image-samples/a.webp',
      thumbUrl: '/image-samples/a-thumb.webp',
    })
  })
})

describe('imagePageSchema', () => {
  it('skips invalid entries instead of failing the page', () => {
    const page = imagePageSchema.parse({
      items: [
        wireImage(),
        { public_id: 'nope' },
        7,
        wireImage({ public_id: ID2 }),
      ],
      next_cursor: 'abc',
      total: 3,
    })
    expect(page.images.map((i) => i.id)).toEqual([ID, ID2])
    expect(page.nextCursor).toBe('abc')
    expect(page.total).toBe(3)
  })

  it('has no cursor and no total when the server sends none', () => {
    expect(imagePageSchema.parse({ items: [] })).toEqual({
      images: [],
      nextCursor: null,
      total: null,
    })
  })
})

describe('templatePageSchema', () => {
  const tpl = (id: number, extra: Record<string, unknown> = {}) => ({
    id,
    title: 'Lighthouse dusk',
    prompt: 'The full prompt',
    prompt_excerpt: 'The ful...',
    image_url: '/image-samples/01-lighthouse-dusk.webp',
    created_at: T,
    ...extra,
  })

  it('maps a template to a showcase image with a tpl reference and the full prompt', () => {
    const page = templatePageSchema.parse({
      items: [
        tpl(3, {
          thumb_url: '/image-samples/01-lighthouse-dusk-thumb.webp',
          width: 1536,
          height: 1024,
          model: 'm',
        }),
      ],
      page: 1,
      page_size: 24,
      total: 1,
    })
    expect(page.images[0]).toMatchObject({
      id: 'tpl_3',
      sample: true,
      kind: 'generate',
      prompt: 'The full prompt',
      thumbUrl: '/image-samples/01-lighthouse-dusk-thumb.webp',
      url: '/image-samples/01-lighthouse-dusk.webp',
      width: 1536,
      height: 1024,
      format: 'webp',
      quota: null,
      requestId: null,
      favorite: false,
    })
  })

  it('falls back to the excerpt, the full image as thumbnail and 1024 x 1024', () => {
    const page = templatePageSchema.parse({
      items: [tpl(4, { prompt: undefined })],
      page: 1,
      page_size: 24,
      total: 1,
    })
    expect(page.images[0]).toMatchObject({
      prompt: 'The ful...',
      thumbUrl: '/image-samples/01-lighthouse-dusk.webp',
      width: 1024,
      height: 1024,
    })
  })

  it('pages by number: the cursor is the next page while more remain', () => {
    expect(
      templatePageSchema.parse({
        items: [tpl(1)],
        page: 1,
        page_size: 24,
        total: 25,
      }).nextCursor
    ).toBe('2')
    expect(
      templatePageSchema.parse({
        items: [tpl(1)],
        page: 2,
        page_size: 24,
        total: 25,
      }).nextCursor
    ).toBeNull()
  })

  it('skips a template with an invalid id', () => {
    const page = templatePageSchema.parse({
      items: [tpl(0), tpl(-1), tpl(2)],
      page: 1,
      page_size: 24,
      total: 3,
    })
    expect(page.images.map((i) => i.id)).toEqual(['tpl_2'])
  })
})

describe('configSchema', () => {
  it('maps limits and models and keeps defaults for missing numbers', () => {
    const config = configSchema.parse({
      models: [
        {
          model: 'gpt-image-2',
          sizes: ['1024x1024'],
          qualities: ['auto'],
          max_n: 4,
          supports_edit: true,
        },
        { sizes: [] },
      ],
      max_prompt_chars: 1000,
      showcase_hosts: ['cdn.example.com'],
    })
    expect(config.models).toEqual([
      {
        model: 'gpt-image-2',
        sizes: ['1024x1024'],
        qualities: ['auto'],
        maxImages: 4,
        supportsEdit: true,
      },
    ])
    expect(config).toMatchObject({
      maxPromptChars: 1000,
      maxUploadBytes: 10 * 1024 * 1024,
      maxImagesPerUser: 5000,
      maxRunningJobs: 2,
      jobsPerMinute: 6,
      jobTimeoutSeconds: 300,
      showcaseHosts: ['cdn.example.com'],
    })
  })

  it('accepts an empty catalog', () => {
    expect(configSchema.parse({}).models).toEqual([])
  })
})

describe('jobSchema', () => {
  const wireJob = (over: Record<string, unknown> = {}) => ({
    id: JOB,
    kind: 'edit',
    status: 'failed',
    failure_reason: 'interrupted',
    prompt: 'A red kite',
    model: 'm',
    size: '1024x1024',
    quality: 'hd',
    n: 2,
    source_ref: 'tpl_5',
    request_id: null,
    quota: null,
    result_refs: [ID],
    created_at: T,
    started_at: T + 1,
    finished_at: null,
    ...over,
  })

  it('maps a job and keeps unknown outcome values as null', () => {
    expect(jobSchema.parse(wireJob())).toMatchObject({
      id: JOB,
      status: 'failed',
      failureReason: 'interrupted',
      count: 2,
      sourceRef: 'tpl_5',
      quota: null,
      resultRefs: [ID],
      startedAt: new Date((T + 1) * 1000).toISOString(),
      finishedAt: null,
    })
    expect(
      jobSchema.parse(wireJob({ failure_reason: 'made_up' })).failureReason
    ).toBeNull()
  })

  it('accepts the id as public_id and the active list as an array or { items }', () => {
    const { id: _id, ...rest } = wireJob()
    void _id
    expect(jobSchema.parse({ ...rest, public_id: JOB }).id).toBe(JOB)
    expect(jobListSchema.parse([wireJob(), { status: 'x' }])).toHaveLength(1)
    expect(jobListSchema.parse({ items: [wireJob()] })).toHaveLength(1)
  })

  it('rejects an unknown status or a bad id', () => {
    expect(jobSchema.safeParse(wireJob({ status: 'done' })).success).toBe(false)
    expect(jobSchema.safeParse(wireJob({ id: 'job_X' })).success).toBe(false)
  })
})

describe('link schemas', () => {
  it('groups links by target and drops repeats and bad refs', () => {
    expect(
      linkListSchema.parse({
        links: [
          { from_ref: ID, to_ref: ID2 },
          { from_ref: ID, to_ref: ID2 },
          { from_ref: 'tpl_1', to_ref: ID2 },
          { from_ref: 'bad', to_ref: ID2 },
        ],
      })
    ).toEqual({ [ID2]: [ID, 'tpl_1'] })
  })

  it('reads the source list after a change and caps it at 8', () => {
    expect(linkResultSchema.parse({ source_refs: [ID] })).toEqual([ID])
    expect(
      linkResultSchema.safeParse({
        source_refs: Array.from({ length: 9 }, () => ID),
      }).success
    ).toBe(false)
  })
})

describe('canvas schemas', () => {
  const wireCanvas = (over: Record<string, unknown> = {}) => ({
    id: CNV,
    name: 'My canvas',
    item_count: 99,
    cover_image_ref: ID,
    created_at: T,
    updated_at: T + 5,
    last_opened_at: T + 9,
    version: 3,
    items: [
      { image_ref: ID, x: 10, y: -20, added_at: T },
      { image_ref: ID, x: 1, y: 1, added_at: T },
      { image_ref: ID2, x: null, y: null, added_at: T },
      { image_ref: 'bad', x: null, y: null, added_at: T },
      { image_ref: 'tpl_9', x: 1.5, y: 0, added_at: T },
      { image_ref: 'tpl_8', x: 5, y: null, added_at: T },
      { image_ref: 'tpl_7', x: 100001, y: 0, added_at: T },
    ],
    ...over,
  })

  it('keeps valid members once, recomputes the count and maps ids and times', () => {
    const canvas = canvasSchema.parse(wireCanvas())
    expect(canvas.items.map((i) => i.imageId)).toEqual([ID, ID2])
    expect(canvas.items[0]).toEqual({
      imageId: ID,
      x: 10,
      y: -20,
      addedAt: new Date(T * 1000).toISOString(),
    })
    expect(canvas.itemCount).toBe(2)
    expect(canvas).toMatchObject({
      id: CNV,
      name: 'My canvas',
      coverImageId: ID,
      version: 3,
    })
  })

  it('treats an invalid name as untitled and requires a valid id and version', () => {
    expect(canvasSchema.parse(wireCanvas({ name: 'bad‮name' })).name).toBeNull()
    expect(canvasSchema.parse(wireCanvas({ name: null })).name).toBeNull()
    expect(canvasSchema.safeParse(wireCanvas({ id: 'cnv_x' })).success).toBe(
      false
    )
    expect(canvasSchema.safeParse(wireCanvas({ version: 0 })).success).toBe(
      false
    )
  })

  it('parses a list page and skips bad entries', () => {
    const list = canvasListSchema.parse({
      items: [{ ...wireCanvas(), items: undefined }, { id: 'bad' }],
      next_cursor: 'c1',
      active_canvas_id: CNV,
      total: 7,
    })
    expect(list.items).toHaveLength(1)
    expect(list).toMatchObject({
      nextCursor: 'c1',
      activeCanvasId: CNV,
      total: 7,
    })
  })

  it('reads the renamed canvas without members, the added members and the new active id', () => {
    const { items: _items, ...summary } = wireCanvas()
    void _items
    expect(
      canvasSummaryEnvelopeSchema.parse({ canvas: summary })
    ).toMatchObject({
      id: CNV,
      name: 'My canvas',
      coverImageId: ID,
    })
    expect(
      canvasAddedItemsSchema.parse({
        items: [
          { image_ref: ID2, x: null, y: null, added_at: T },
          { image_ref: 'nope', x: null, y: null, added_at: T },
        ],
      })
    ).toEqual([
      {
        imageId: ID2,
        x: null,
        y: null,
        addedAt: new Date(T * 1000).toISOString(),
      },
    ])
    expect(canvasDeletedSchema.parse({ active_canvas_id: CNV })).toBe(CNV)
    expect(
      canvasDeletedSchema.safeParse({ active_canvas_id: 'x' }).success
    ).toBe(false)
  })
})
