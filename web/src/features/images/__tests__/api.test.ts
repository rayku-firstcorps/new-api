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
import { afterEach, describe, expect, it, vi } from 'vitest'

import { api } from '@/lib/api'

import {
  addCanvasItems,
  clearCanvas,
  createImageJob,
  deleteImages,
  fetchImageBlob,
  getImageConfig,
  getShowcaseImage,
  deleteCanvas,
  linkImages,
  listImagesByRefs,
  listShowcase,
  removeCanvasItem,
  renameCanvas,
  saveCanvasPositions,
  unlinkImages,
  uploadImage,
} from '../api'
import { imageErrorCode } from '../lib/errors'

const ok = (data: unknown) => ({ data: { success: true, message: '', data } })
const id = (n: number) => `img_${String(n).padStart(20, '0')}`
const T = 1_780_000_000
const wireImage = (n: number) => ({
  public_id: id(n),
  created_at: T,
  prompt: 'p',
})
const wireCanvas = (n = 1) => ({
  id: `cnv_${String(n).padStart(20, '0')}`,
  name: null,
  item_count: 0,
  created_at: T,
  updated_at: T,
  last_opened_at: T,
  version: 1,
  items: [],
})

afterEach(() => vi.restoreAllMocks())

describe('listImagesByRefs', () => {
  it('splits long lists into requests of 100 refs and returns the images in the order asked', async () => {
    const refs = Array.from({ length: 250 }, (_, i) => id(i))
    const get = vi
      .spyOn(api, 'get')
      .mockImplementation(async (_url, config) => {
        const asked = String(
          (config as { params: { refs: string } }).params.refs
        ).split(',')
        // The server answers in its own (reversed) order and skips one unknown ref.
        return ok({
          items: asked
            .filter((r) => r !== id(7))
            .reverse()
            .map((r) => ({ public_id: r, created_at: T })),
        })
      })
    const images = await listImagesByRefs([...refs, refs[0]])
    expect(get).toHaveBeenCalledTimes(3)
    const sizes = get.mock.calls.map(
      (c) =>
        String((c[1] as { params: { refs: string } }).params.refs).split(',')
          .length
    )
    expect(sizes).toEqual([100, 100, 50])
    expect(images.map((i) => i.id)).toEqual(refs.filter((r) => r !== id(7)))
  })

  it('makes no request for an empty list', async () => {
    const get = vi.spyOn(api, 'get')
    expect(await listImagesByRefs([])).toEqual([])
    expect(get).not.toHaveBeenCalled()
  })
})

describe('listShowcase', () => {
  it('maps the cursor to a page number and the search text to the keyword', async () => {
    const get = vi.spyOn(api, 'get').mockResolvedValue(
      ok({
        items: [{ id: 3, image_url: '/image-samples/a.webp', created_at: T }],
        page: 2,
        page_size: 40,
        total: 100,
      })
    )
    const page = await listShowcase({ q: 'sea', cursor: '2' })
    expect(get.mock.calls[0][0]).toBe('/api/image-generation/templates')
    expect(get.mock.calls[0][1]?.params).toEqual({
      keyword: 'sea',
      page: 2,
      page_size: 40,
    })
    expect(page.images[0].id).toBe('tpl_3')
    expect(page.nextCursor).toBe('3')
  })

  it('starts at page 1 for a missing or invalid cursor', async () => {
    const get = vi
      .spyOn(api, 'get')
      .mockResolvedValue(ok({ items: [], page: 1, page_size: 40, total: 0 }))
    await listShowcase({ cursor: 'abc' })
    await listShowcase({})
    expect(
      (get.mock.calls[0][1] as { params: { page: number } }).params.page
    ).toBe(1)
    expect(
      (get.mock.calls[1][1] as { params: { page: number } }).params.page
    ).toBe(1)
  })
})

describe('getShowcaseImage', () => {
  it('reads the public template detail by its numeric id and returns a tpl_ image', async () => {
    const get = vi.spyOn(api, 'get').mockResolvedValue(
      ok({
        id: 7,
        prompt: 'A full prompt',
        image_url: '/image-samples/a.webp',
        width: 1536,
        height: 1024,
        created_at: T,
      })
    )
    const image = await getShowcaseImage('tpl_7')
    expect(get.mock.calls[0][0]).toBe('/api/image-generation/templates/7')
    expect(image).toMatchObject({
      id: 'tpl_7',
      prompt: 'A full prompt',
      sample: true,
      width: 1536,
    })
  })
})

describe('createImageJob', () => {
  it('sends the prompt and idempotency key in the body only, snake_case, omitting empty optionals', async () => {
    const post = vi.spyOn(api, 'post').mockResolvedValue(
      ok({
        id: 'job_abcdefghij0123456789',
        status: 'queued',
        created_at: T,
        n: 2,
      })
    )
    const job = await createImageJob({
      idempotencyKey: 'key-1',
      prompt: 'A secret prompt',
      model: 'gpt-image-2',
      size: '1024x1024',
      quality: 'hd',
      count: 2,
      sourceRef: null,
      group: 'default',
      canvasId: null,
    })
    expect(post.mock.calls[0][0]).toBe('/api/images/jobs')
    expect(post.mock.calls[0][1]).toEqual({
      idempotency_key: 'key-1',
      prompt: 'A secret prompt',
      model: 'gpt-image-2',
      size: '1024x1024',
      quality: 'hd',
      n: 2,
      group: 'default',
      source_ref: undefined,
      canvas_id: undefined,
    })
    expect(post.mock.calls[0][2]).toMatchObject({ skipErrorHandler: true })
    expect(job).toMatchObject({ status: 'queued', count: 2 })
  })

  it('throws a failed business response with the IMAGE_* code readable from the error', async () => {
    vi.spyOn(api, 'post').mockResolvedValue({
      data: {
        success: false,
        message: 'Not enough credits',
        code: 'IMAGE_QUOTA_INSUFFICIENT',
      },
    })
    const error = await createImageJob({
      idempotencyKey: 'k',
      prompt: 'p',
      model: 'm',
      size: '',
      quality: '',
      count: 1,
      sourceRef: null,
      group: 'g',
      canvasId: null,
    }).catch((e: unknown) => e)
    expect(error).toBeInstanceOf(Error)
    expect(imageErrorCode(error)).toBe('IMAGE_QUOTA_INSUFFICIENT')
  })

  it('rejects a malformed job response instead of returning garbage', async () => {
    vi.spyOn(api, 'post').mockResolvedValue(ok({ id: 'nope' }))
    await expect(
      createImageJob({
        idempotencyKey: 'k',
        prompt: 'p',
        model: 'm',
        size: '',
        quality: '',
        count: 1,
        sourceRef: null,
        group: 'g',
        canvasId: null,
      })
    ).rejects.toBeDefined()
  })
})

describe('deleteImages', () => {
  it('deletes at most 100 images per request', async () => {
    const post = vi.spyOn(api, 'post').mockResolvedValue(ok(null))
    await deleteImages(Array.from({ length: 250 }, (_, i) => id(i)))
    expect(
      post.mock.calls.map((c) => (c[1] as { ids: string[] }).ids.length)
    ).toEqual([100, 100, 50])
    expect(post.mock.calls.every((c) => c[0] === '/api/images/delete')).toBe(
      true
    )
  })

  it('stops at the first failed chunk', async () => {
    const post = vi
      .spyOn(api, 'post')
      .mockResolvedValueOnce(ok(null))
      .mockResolvedValueOnce({ data: { success: false, message: 'no' } })
    await expect(
      deleteImages(Array.from({ length: 250 }, (_, i) => id(i)))
    ).rejects.toThrow()
    expect(post).toHaveBeenCalledTimes(2)
  })
})

describe('uploadImage / fetchImageBlob', () => {
  it('uploads the file as multipart form data', async () => {
    const post = vi
      .spyOn(api, 'post')
      .mockResolvedValue(ok({ ...wireImage(1), kind: 'upload' }))
    const image = await uploadImage(
      new Blob(['x'], { type: 'image/png' }),
      'photo.png'
    )
    expect(post.mock.calls[0][0]).toBe('/api/images/uploads')
    const form = post.mock.calls[0][1] as FormData
    expect(form).toBeInstanceOf(FormData)
    expect((form.get('file') as File).name).toBe('photo.png')
    expect(image.kind).toBe('upload')
  })

  it('fetches a private file as a blob through the shared client, without toasts or de-duplication', async () => {
    const blob = new Blob(['x'], { type: 'image/png' })
    const get = vi.spyOn(api, 'get').mockResolvedValue({ data: blob })
    expect(await fetchImageBlob(`/api/images/${id(1)}/file`)).toBe(blob)
    expect(get.mock.calls[0][1]).toMatchObject({
      responseType: 'blob',
      skipErrorHandler: true,
      skipBusinessError: true,
      disableDuplicate: true,
    })
  })
})

describe('getImageConfig', () => {
  it('reads the public config without an error toast', async () => {
    const get = vi.spyOn(api, 'get').mockResolvedValue(
      ok({
        models: [
          {
            model: 'm',
            sizes: [],
            qualities: [],
            max_n: 2,
            supports_edit: false,
          },
        ],
      })
    )
    const config = await getImageConfig()
    expect(get.mock.calls[0][0]).toBe('/api/images/config')
    expect(get.mock.calls[0][1]).toMatchObject({ skipErrorHandler: true })
    expect(config.models[0].maxImages).toBe(2)
  })
})

describe('links', () => {
  it('binds with a JSON body and unbinds with query parameters', async () => {
    const post = vi
      .spyOn(api, 'post')
      .mockResolvedValue(ok({ source_refs: [id(1)] }))
    const del = vi.spyOn(api, 'delete').mockResolvedValue(ok(null))
    expect(await linkImages(id(1), id(2))).toEqual([id(1)])
    expect(post.mock.calls[0][1]).toEqual({ from_ref: id(1), to_ref: id(2) })
    await unlinkImages(id(1), id(2))
    expect(del.mock.calls[0][0]).toBe('/api/images/links')
    expect(del.mock.calls[0][1]?.params).toEqual({
      from_ref: id(1),
      to_ref: id(2),
    })
  })
})

describe('canvases', () => {
  it('adds members 16 at a time and returns the members that were added', async () => {
    const post = vi.spyOn(api, 'post').mockImplementation(async (_url, body) =>
      ok({
        items: (body as { image_refs: string[] }).image_refs.map((ref) => ({
          image_ref: ref,
          x: null,
          y: null,
          added_at: T,
        })),
      })
    )
    const added = await addCanvasItems(
      wireCanvas().id,
      Array.from({ length: 40 }, (_, i) => id(i))
    )
    expect(
      post.mock.calls.map(
        (c) => (c[1] as { image_refs: string[] }).image_refs.length
      )
    ).toEqual([16, 16, 8])
    expect(post.mock.calls[0][0]).toBe(
      `/api/images/canvases/${wireCanvas().id}/items`
    )
    expect(added).toHaveLength(40)
  })

  it('sends the previous canvas for the conflict check when clearing', async () => {
    const post = vi
      .spyOn(api, 'post')
      .mockResolvedValue(ok({ canvas: wireCanvas(2), reused: true }))
    const result = await clearCanvas(wireCanvas(1).id)
    expect(post.mock.calls[0][0]).toBe('/api/images/canvases')
    expect(post.mock.calls[0][1]).toEqual({
      previous_canvas_id: wireCanvas(1).id,
    })
    expect(result.reused).toBe(true)
  })

  it('renames with the version for the optimistic check and reads the summary back', async () => {
    const { items: _items, ...summary } = wireCanvas()
    void _items
    const patch = vi
      .spyOn(api, 'patch')
      .mockResolvedValue(
        ok({ canvas: { ...summary, name: 'Mine', version: 2 } })
      )
    const renamed = await renameCanvas(wireCanvas().id, 'Mine', 1)
    expect(patch.mock.calls[0][1]).toEqual({ name: 'Mine', version: 1 })
    expect(renamed).toMatchObject({ name: 'Mine', version: 2 })
  })

  it('deleting resolves to the canvas that is active afterwards', async () => {
    const del = vi
      .spyOn(api, 'delete')
      .mockResolvedValue(ok({ active_canvas_id: wireCanvas(3).id }))
    expect(await deleteCanvas(wireCanvas(1).id)).toBe(wireCanvas(3).id)
    expect(del.mock.calls[0][0]).toBe(
      `/api/images/canvases/${wireCanvas(1).id}`
    )
  })

  it('removes a member by its reference', async () => {
    const del = vi.spyOn(api, 'delete').mockResolvedValue(ok({}))
    await removeCanvasItem(wireCanvas().id, 'tpl_4')
    expect(del.mock.calls[0][0]).toBe(
      `/api/images/canvases/${wireCanvas().id}/items/tpl_4`
    )
  })

  it('saves positions as image_ref / x / y, with null returning a node to the automatic layout', async () => {
    const put = vi.spyOn(api, 'put').mockResolvedValue(ok({}))
    await saveCanvasPositions(wireCanvas().id, [
      { imageId: id(1), x: 10, y: 20 },
      { imageId: id(2), x: null, y: null },
    ])
    expect(put.mock.calls[0][0]).toBe(
      `/api/images/canvases/${wireCanvas().id}/positions`
    )
    expect(put.mock.calls[0][1]).toEqual({
      positions: [
        { image_ref: id(1), x: 10, y: 20 },
        { image_ref: id(2), x: null, y: null },
      ],
      reset: false,
    })
  })

  it('can reset every position at once', async () => {
    const put = vi.spyOn(api, 'put').mockResolvedValue(ok({}))
    await saveCanvasPositions(wireCanvas().id, [], { reset: true })
    expect(put.mock.calls[0][1]).toEqual({ positions: [], reset: true })
  })
})
