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
import type { z } from 'zod'

import { api } from '@/lib/api'
import { requireServerSuccess } from '@/lib/server-error-message'

import {
  CANVAS_ADD_MAX,
  CANVAS_LIST_LIMIT_DEFAULT,
  CANVAS_LIST_LIMIT_MAX,
  IMAGE_DELETE_LIMIT,
  IMAGES_API,
} from './constants'
import {
  type CanvasItem,
  type CanvasList,
  type CanvasListOptions,
  type CanvasPositionPatch,
  type CanvasSummary,
  type ImageCanvas,
  normalizeCanvasQuery,
} from './lib/image-canvases'
import {
  chunkIds,
  clampImageLimit,
  type ImageListParams,
} from './lib/image-gallery'
import {
  canvasListSchema,
  canvasAddedItemsSchema,
  canvasDeletedSchema,
  canvasEnvelopeSchema,
  canvasSummaryEnvelopeSchema,
  configSchema,
  imagePageSchema,
  imageSchema,
  jobListSchema,
  jobSchema,
  linkListSchema,
  linkResultSchema,
  newCanvasSchema,
  templatePageSchema,
  templateSchema,
} from './lib/schemas'
import type {
  CreateImageJobInput,
  GeneratedImage,
  ImageJob,
  ImageLinkMap,
  ImagePage,
  ImageStudioConfig,
} from './types'

/**
 * Every request of the images feature. Responses use the gateway envelope
 * `{ success, message, data }`; a failed business response throws (with the original payload as
 * the cause, so `imageErrorCode` can read the `IMAGE_*` code) and the data is parsed by the zod
 * schemas, which turn snake_case into the domain types. Prompts and idempotency keys are only ever
 * sent in request bodies; nothing here logs, caches in storage or puts them in a URL.
 */

type RequestOptions = { signal?: AbortSignal }

/** Refs per `GET` request: keeps the URL far below proxy limits. */
const REFS_PER_REQUEST = 100

/** Rejects a failed business response, then parses its `data`. */
function parseData<S extends z.ZodType>(schema: S, body: unknown): z.output<S> {
  const response = requireServerSuccess(body) as { data?: unknown } | undefined
  return schema.parse(response?.data)
}

// ------------------------------------------------------------------------------- config

export async function getImageConfig(
  opts: RequestOptions = {}
): Promise<ImageStudioConfig> {
  const res = await api.get(IMAGES_API.config, {
    signal: opts.signal,
    skipErrorHandler: true,
  })
  return parseData(configSchema, res.data)
}

// ------------------------------------------------------------------------- one-time flags

/**
 * Saves the one-time flags of the image pages (`users.setting`, through the onboarding endpoint:
 * the server only accepts these two booleans from it).
 */
export async function updateImagesFlags(body: {
  images_welcome_dismissed?: boolean
  images_next_step_shown?: boolean
}): Promise<void> {
  const res = await api.put('/api/user/onboarding', body)
  requireServerSuccess(res.data)
}

// ------------------------------------------------------------------------------- library

export async function listImages(
  params: ImageListParams,
  opts: RequestOptions = {}
): Promise<ImagePage> {
  const res = await api.get(IMAGES_API.library, {
    params,
    signal: opts.signal,
  })
  return parseData(imagePageSchema, res.data)
}

/** One page of the showcase (the template list). `cursor` is the page number. */
export async function listShowcase(
  params: { q?: string; cursor?: string | null; limit?: number },
  opts: RequestOptions = {}
): Promise<ImagePage> {
  const page = Number.parseInt(params.cursor ?? '1', 10)
  const res = await api.get(IMAGES_API.templates, {
    params: {
      keyword: params.q || undefined,
      page: Number.isInteger(page) && page > 0 ? page : 1,
      page_size: clampImageLimit(params.limit),
    },
    signal: opts.signal,
    skipErrorHandler: true,
  })
  return parseData(templatePageSchema, res.data)
}

/** One showcase image by its `tpl_{n}` reference: the public template detail (no session). */
export async function getShowcaseImage(
  ref: string,
  opts: RequestOptions = {}
): Promise<GeneratedImage> {
  const id = ref.replace(/^tpl_/, '')
  const res = await api.get(
    `${IMAGES_API.templates}/${encodeURIComponent(id)}`,
    {
      signal: opts.signal,
      skipErrorHandler: true,
    }
  )
  return parseData(templateSchema, res.data)
}

/**
 * Exact lookup by reference (the canvas members, the history covers): the images the viewer may
 * see, in the order of `refs`, unknown refs skipped. Requests are split so no URL gets long.
 */
export async function listImagesByRefs(
  refs: readonly string[],
  opts: RequestOptions = {}
): Promise<GeneratedImage[]> {
  const unique = [...new Set(refs)]
  const pages = await Promise.all(
    chunkIds(unique, REFS_PER_REQUEST).map(async (chunk) => {
      const res = await api.get(IMAGES_API.library, {
        params: { refs: chunk.join(',') },
        signal: opts.signal,
      })
      return parseData(imagePageSchema, res.data).images
    })
  )
  const byId = new Map(pages.flat().map((img) => [img.id, img]))
  return unique.flatMap((ref) => byId.get(ref) ?? [])
}

export async function getImage(
  id: string,
  opts: RequestOptions = {}
): Promise<GeneratedImage> {
  const res = await api.get(`${IMAGES_API.library}/${encodeURIComponent(id)}`, {
    signal: opts.signal,
  })
  return parseData(imageSchema, res.data)
}

/** The viewer's own image made by a usage request, or `null` (Usage "View image" link). */
export async function findImageByRequestId(
  requestId: string,
  opts: RequestOptions = {}
): Promise<GeneratedImage | null> {
  const res = await api.get(IMAGES_API.library, {
    params: { request_id: requestId, limit: 1 },
    signal: opts.signal,
    skipErrorHandler: true,
  })
  return parseData(imagePageSchema, res.data).images[0] ?? null
}

export async function setImageFavorite(
  id: string,
  favorite: boolean
): Promise<GeneratedImage> {
  const res = await api.patch(
    `${IMAGES_API.library}/${encodeURIComponent(id)}`,
    { favorite }
  )
  return parseData(imageSchema, res.data)
}

/** Deletes images (at most 100 per request; larger lists are split). */
export async function deleteImages(ids: readonly string[]): Promise<void> {
  for (const chunk of chunkIds(ids, IMAGE_DELETE_LIMIT)) {
    const res = await api.post(IMAGES_API.delete, { ids: chunk })
    requireServerSuccess(res.data)
  }
}

/** Uploads a source image; the result is a `kind: upload` library image (a root on the canvas). */
export async function uploadImage(
  file: Blob,
  fileName: string,
  opts: RequestOptions = {}
): Promise<GeneratedImage> {
  const form = new FormData()
  form.append('file', file, fileName)
  const res = await api.post(IMAGES_API.uploads, form, { signal: opts.signal })
  return parseData(imageSchema, res.data)
}

/**
 * Fetches one of our own image files as a blob. An `<img>` cannot send the session's Bearer
 * token, so private images go through the shared client; the caller owns the object URL.
 */
export async function fetchImageBlob(
  path: string,
  opts: RequestOptions = {}
): Promise<Blob> {
  const res = await api.get<Blob>(path, {
    responseType: 'blob',
    signal: opts.signal,
    // React Query owns deduplication and cancellation for these requests.
    disableDuplicate: true,
    skipErrorHandler: true,
    skipBusinessError: true,
  })
  return res.data
}

// ---------------------------------------------------------------------------------- jobs

export async function createImageJob(
  input: CreateImageJobInput,
  opts: RequestOptions = {}
): Promise<ImageJob> {
  const res = await api.post(
    IMAGES_API.jobs,
    {
      idempotency_key: input.idempotencyKey,
      prompt: input.prompt,
      model: input.model,
      size: input.size,
      quality: input.quality,
      n: input.count,
      group: input.group,
      source_ref: input.sourceRef ?? undefined,
      canvas_id: input.canvasId ?? undefined,
    },
    { signal: opts.signal, skipErrorHandler: true }
  )
  return parseData(jobSchema, res.data)
}

export async function getImageJob(
  id: string,
  opts: RequestOptions = {}
): Promise<ImageJob> {
  const res = await api.get(`${IMAGES_API.jobs}/${encodeURIComponent(id)}`, {
    signal: opts.signal,
    skipErrorHandler: true,
  })
  return parseData(jobSchema, res.data)
}

/** Running and recently finished jobs, so a reloaded page can show its ghost nodes again. */
export async function listActiveImageJobs(
  opts: RequestOptions = {}
): Promise<ImageJob[]> {
  const res = await api.get(IMAGES_API.jobs, {
    params: { active: 1 },
    signal: opts.signal,
    skipErrorHandler: true,
  })
  return parseData(jobListSchema, res.data)
}

/** Only a queued job can be canceled; a running one answers `IMAGE_ALREADY_RUNNING`. */
export async function cancelImageJob(id: string): Promise<ImageJob> {
  const res = await api.post(
    `${IMAGES_API.jobs}/${encodeURIComponent(id)}/cancel`,
    {},
    { skipErrorHandler: true }
  )
  return parseData(jobSchema, res.data)
}

// --------------------------------------------------------------------------------- links

export async function getImageLinks(
  refs: readonly string[],
  opts: RequestOptions = {}
): Promise<ImageLinkMap> {
  const unique = [...new Set(refs)]
  const maps = await Promise.all(
    chunkIds(unique, REFS_PER_REQUEST).map(async (chunk) => {
      const res = await api.get(IMAGES_API.links, {
        params: { refs: chunk.join(',') },
        signal: opts.signal,
      })
      return parseData(linkListSchema, res.data)
    })
  )
  const merged: Record<string, string[]> = {}
  for (const map of maps) {
    for (const [to, sources] of Object.entries(map)) {
      const list = (merged[to] ??= [])
      for (const from of sources) if (!list.includes(from)) list.push(from)
    }
  }
  return merged
}

/** Adds `from → to`; resolves to the source list of `to`. A broken rule throws `IMAGE_LINK_*`. */
export async function linkImages(
  fromRef: string,
  toRef: string
): Promise<string[]> {
  const res = await api.post(
    IMAGES_API.links,
    { from_ref: fromRef, to_ref: toRef },
    { skipErrorHandler: true }
  )
  return parseData(linkResultSchema, res.data)
}

/** Removes `from → to`; a link that does not exist counts as removed. */
export async function unlinkImages(
  fromRef: string,
  toRef: string
): Promise<void> {
  const res = await api.delete(IMAGES_API.links, {
    params: { from_ref: fromRef, to_ref: toRef },
    skipErrorHandler: true,
  })
  requireServerSuccess(res.data)
}

// ------------------------------------------------------------------------------- canvases

const canvasPath = (id: string, tail = ''): string =>
  `${IMAGES_API.canvases}/${encodeURIComponent(id)}${tail}`

/** The active canvas; the server creates the first one when there is none. */
export async function getActiveCanvas(
  opts: RequestOptions = {}
): Promise<ImageCanvas> {
  const res = await api.get(`${IMAGES_API.canvases}/active`, {
    signal: opts.signal,
  })
  return parseData(canvasEnvelopeSchema, res.data).canvas
}

export async function listCanvases(
  options: CanvasListOptions = {},
  opts: RequestOptions = {}
): Promise<CanvasList> {
  const limit = Math.min(
    CANVAS_LIST_LIMIT_MAX,
    Math.max(1, Math.floor(options.limit ?? CANVAS_LIST_LIMIT_DEFAULT))
  )
  const q = normalizeCanvasQuery(options.q ?? '')
  const res = await api.get(IMAGES_API.canvases, {
    params: { cursor: options.cursor || undefined, limit, q: q || undefined },
    signal: opts.signal,
  })
  return parseData(canvasListSchema, res.data)
}

export async function getCanvas(
  id: string,
  opts: RequestOptions = {}
): Promise<ImageCanvas> {
  const res = await api.get(canvasPath(id), { signal: opts.signal })
  return parseData(canvasEnvelopeSchema, res.data).canvas
}

/**
 * Clear canvas: starts a new empty canvas and makes it active (`reused` when the active one was
 * already empty). `previousCanvasId` lets the server answer `IMAGE_CONFLICT` when another tab
 * changed the active canvas meanwhile.
 */
export async function clearCanvas(
  previousCanvasId: string
): Promise<{ canvas: ImageCanvas; reused: boolean }> {
  const res = await api.post(
    IMAGES_API.canvases,
    { previous_canvas_id: previousCanvasId },
    { skipErrorHandler: true }
  )
  return parseData(newCanvasSchema, res.data)
}

export async function openCanvas(id: string): Promise<ImageCanvas> {
  const res = await api.post(canvasPath(id, '/activate'), {})
  return parseData(canvasEnvelopeSchema, res.data).canvas
}

/** Renames with optimistic concurrency (`version`); an empty name makes it untitled. */
export async function renameCanvas(
  id: string,
  name: string | null,
  version: number
): Promise<CanvasSummary> {
  const res = await api.patch(
    canvasPath(id),
    { name, version },
    { skipErrorHandler: true }
  )
  return parseData(canvasSummaryEnvelopeSchema, res.data)
}

/** Deletes a canvas (never its images); resolves to the canvas that is active afterwards. */
export async function deleteCanvas(id: string): Promise<string> {
  const res = await api.delete(canvasPath(id), { skipErrorHandler: true })
  return parseData(canvasDeletedSchema, res.data)
}

/** Adds members (16 refs per request); resolves to the members that were actually added. */
export async function addCanvasItems(
  id: string,
  refs: readonly string[]
): Promise<CanvasItem[]> {
  const added: CanvasItem[] = []
  for (const chunk of chunkIds(refs, CANVAS_ADD_MAX)) {
    const res = await api.post(
      canvasPath(id, '/items'),
      { image_refs: chunk },
      { skipErrorHandler: true }
    )
    added.push(...parseData(canvasAddedItemsSchema, res.data))
  }
  return added
}

/** Takes one member off a canvas; a member that is not there is not an error. */
export async function removeCanvasItem(id: string, ref: string): Promise<void> {
  const res = await api.delete(
    canvasPath(id, `/items/${encodeURIComponent(ref)}`),
    { skipErrorHandler: true }
  )
  requireServerSuccess(res.data)
}

/**
 * Saves dragged positions; `x` and `y` both `null` return a node to the automatic layout, and
 * `reset` returns every node of the canvas ("Tidy up").
 */
export async function saveCanvasPositions(
  id: string,
  patches: readonly CanvasPositionPatch[],
  opts: { reset?: boolean } = {}
): Promise<void> {
  const res = await api.put(
    canvasPath(id, '/positions'),
    {
      positions: patches.map((p) => ({ image_ref: p.imageId, x: p.x, y: p.y })),
      reset: opts.reset === true,
    },
    { skipErrorHandler: true }
  )
  requireServerSuccess(res.data)
}
