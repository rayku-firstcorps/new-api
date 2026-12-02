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
import { z } from 'zod'

import {
  CANVAS_ITEMS_MAX,
  IMAGE_FAILURE_REASONS,
  IMAGE_FORMATS,
  IMAGE_KINDS,
  IMAGE_MAX_SOURCES,
} from '../constants'
import type {
  GeneratedImage,
  ImageJob,
  ImagePage,
  ImageStudioConfig,
} from '../types'
import {
  isCanvasId,
  isImageId,
  isImageRef,
  isJobId,
  isTemplateRef,
} from './ids'
import {
  isCanvasCoord,
  validateCanvasName,
  type CanvasItem,
  type CanvasList,
  type CanvasSummary,
  type ImageCanvas,
} from './image-canvases'
import { privateImagePath } from './image-url'

/**
 * Wire schemas: the snake_case JSON the backend sends, parsed straight into the camelCase domain
 * types. The server is the authority, but the client still never trusts a shape: ids are
 * format-checked, optional fields get safe defaults, and a bad list entry is skipped instead of
 * failing the whole page. The input types (`z.input`) are the wire types.
 */

const toIso = (seconds: number): string =>
  new Date(seconds * 1000).toISOString()

/** Unix seconds (the backend's time unit). */
const seconds = z.number().finite().nonnegative().max(8_640_000_000_000)
const nullableIso = seconds
  .nullish()
  .transform((v) => (v == null ? null : toIso(v)))

/** Parses every entry, keeps the valid ones and drops the rest. */
function lenientList<S extends z.ZodType>(schema: S) {
  return z.array(z.unknown()).transform((items) => {
    const out: z.output<S>[] = []
    for (const item of items) {
      const parsed = schema.safeParse(item)
      if (parsed.success) out.push(parsed.data)
    }
    return out
  })
}

const positiveInt = (fallback: number) =>
  z.number().int().positive().catch(fallback)

// ---------------------------------------------------------------------------------- images

const KNOWN_FORMATS: readonly string[] = IMAGE_FORMATS

/** The format a showcase file has, read from its address (templates carry no format field). */
function formatFromUrl(url: string): GeneratedImage['format'] {
  const ext = /\.(png|jpe?g|webp)(?:$|\?)/i.exec(url)?.[1]?.toLowerCase()
  if (ext === 'png') return 'png'
  if (ext === 'jpg' || ext === 'jpeg') return 'jpeg'
  return 'webp'
}

/**
 * One image as `ImageView` (controller/image_library.go) sends it: `public_id` is an `img_…` id or
 * a `tpl_{n}` reference, `kind` is `showcase` for a template, and `file_url` / `thumb_url` are our
 * own private paths (or the template's own address).
 */
export const imageSchema = z
  .object({
    public_id: z.string().refine(isImageRef),
    kind: z.enum([...IMAGE_KINDS, 'showcase']).catch('generate'),
    prompt: z.string().catch(''),
    model: z.string().catch(''),
    size: z.string().catch(''),
    quality: z.string().catch(''),
    width: positiveInt(1024),
    height: positiveInt(1024),
    format: z.string().catch(''),
    bytes: z.number().int().nonnegative().nullish().catch(null),
    favorite: z.boolean().catch(false),
    job_id: z.string().refine(isJobId).nullish().catch(null),
    request_id: z.string().max(128).nullish().catch(null),
    quota: z.number().finite().nullish().catch(null),
    source_refs: z
      .array(z.string().refine(isImageRef))
      .max(IMAGE_MAX_SOURCES)
      .catch([]),
    file_url: z.string().optional().catch(undefined),
    thumb_url: z.string().optional().catch(undefined),
    created_at: seconds,
  })
  .transform((v): GeneratedImage => {
    const own = isImageId(v.public_id)
    const sample = v.kind === 'showcase' || isTemplateRef(v.public_id)
    const url =
      v.file_url ?? (own ? (privateImagePath(v.public_id, 'file') ?? '') : '')
    const thumbUrl =
      v.thumb_url ??
      (own ? (privateImagePath(v.public_id, 'thumb') ?? url) : url)
    let format = formatFromUrl(url)
    if (!sample && KNOWN_FORMATS.includes(v.format)) {
      format = v.format as GeneratedImage['format']
    }
    return {
      id: v.public_id,
      jobId: v.job_id ?? null,
      createdAt: toIso(v.created_at),
      model: v.model,
      prompt: v.prompt,
      kind: v.kind === 'showcase' ? 'generate' : v.kind,
      sourceImageIds: [...new Set(v.source_refs)].filter(
        (s) => s !== v.public_id
      ),
      size: v.size,
      quality: v.quality,
      width: v.width,
      height: v.height,
      format,
      thumbUrl,
      url,
      bytes: v.bytes ?? null,
      favorite: v.favorite,
      sample,
      // An empty request id means "none" (a showcase or uploaded image).
      quota: v.quota ?? null,
      requestId: v.request_id || null,
    }
  })

export type ImageDto = z.input<typeof imageSchema>

export const imagePageSchema = z
  .object({
    items: lenientList(imageSchema),
    next_cursor: z.string().max(512).nullish().catch(null),
    total: z.number().int().nonnegative().nullish().catch(null),
  })
  .transform((v): ImagePage => ({
    images: v.items,
    nextCursor: v.next_cursor ?? null,
    total: v.total ?? null,
  }))

/** A showcase template (`/api/image-generation/templates`) as an image with a `tpl_{id}` ref. */
export const templateSchema = z
  .object({
    id: z.number().int().positive().max(9_999_999_999),
    title: z.string().catch(''),
    prompt: z.string().optional().catch(undefined),
    prompt_excerpt: z.string().optional().catch(undefined),
    image_url: z.string().catch(''),
    thumb_url: z.string().nullish().catch(null),
    width: z.number().int().positive().nullish().catch(null),
    height: z.number().int().positive().nullish().catch(null),
    model: z.string().nullish().catch(null),
    created_at: seconds.catch(0),
  })
  .transform((v): GeneratedImage => {
    const url = v.image_url
    return {
      id: `tpl_${v.id}`,
      jobId: null,
      createdAt: toIso(v.created_at),
      model: v.model ?? '',
      prompt: v.prompt ?? v.prompt_excerpt ?? '',
      kind: 'generate',
      sourceImageIds: [],
      size: '',
      quality: '',
      width: v.width ?? 1024,
      height: v.height ?? 1024,
      format: formatFromUrl(url),
      thumbUrl: v.thumb_url || url,
      url,
      bytes: null,
      favorite: false,
      sample: true,
      quota: null,
      requestId: null,
    }
  })

export type TemplateDto = z.input<typeof templateSchema>

export const templatePageSchema = z
  .object({
    items: lenientList(templateSchema),
    page: z.number().int().positive().catch(1),
    page_size: z.number().int().positive().catch(24),
    total: z.number().int().nonnegative().catch(0),
  })
  .transform((v): ImagePage => ({
    images: v.items,
    // The showcase pages by number; the cursor is the next page number.
    nextCursor: v.page * v.page_size < v.total ? String(v.page + 1) : null,
    total: v.total,
  }))

// ------------------------------------------------------------------------------------ config

const stringList = z.array(z.string()).catch([])

export const configSchema = z
  .object({
    models: lenientList(
      z.object({
        model: z.string().min(1),
        sizes: stringList,
        qualities: stringList,
        max_n: z.number().int().min(1).max(4).catch(1),
        supports_edit: z.boolean().catch(false),
      })
    ).catch([]),
    max_prompt_chars: positiveInt(32_000),
    max_upload_bytes: positiveInt(10 * 1024 * 1024),
    max_images_per_user: positiveInt(5000),
    max_running_jobs_per_user: positiveInt(2),
    jobs_per_minute_per_user: positiveInt(6),
    job_timeout_seconds: positiveInt(300),
    showcase_hosts: stringList,
    // An older server omits it: keep today's behaviour (configured).
    generation_configured: z.boolean().catch(true),
    group_ratio: z.number().positive().nullish().catch(null),
  })
  .transform((v): ImageStudioConfig => ({
    models: v.models.map((m) => ({
      model: m.model,
      sizes: m.sizes,
      qualities: m.qualities,
      maxImages: m.max_n,
      supportsEdit: m.supports_edit,
    })),
    maxPromptChars: v.max_prompt_chars,
    maxUploadBytes: v.max_upload_bytes,
    maxImagesPerUser: v.max_images_per_user,
    maxRunningJobs: v.max_running_jobs_per_user,
    jobsPerMinute: v.jobs_per_minute_per_user,
    jobTimeoutSeconds: v.job_timeout_seconds,
    showcaseHosts: v.showcase_hosts,
    generationConfigured: v.generation_configured,
    groupRatio: v.group_ratio ?? null,
  }))

export type ConfigDto = z.input<typeof configSchema>

// -------------------------------------------------------------------------------------- jobs

export const jobSchema = z
  .object({
    // The job endpoints are not built yet: the id is read from `public_id` (the library's
    // naming) or `id`, whichever the server uses.
    public_id: z.string().refine(isJobId).optional(),
    id: z.string().refine(isJobId).optional(),
    kind: z.enum(['generate', 'edit']).catch('generate'),
    status: z.enum(['queued', 'running', 'succeeded', 'failed', 'canceled']),
    failure_reason: z.enum(IMAGE_FAILURE_REASONS).nullish().catch(null),
    prompt: z.string().catch(''),
    model: z.string().catch(''),
    size: z.string().catch(''),
    quality: z.string().catch(''),
    n: positiveInt(1),
    source_ref: z.string().refine(isImageRef).nullish().catch(null),
    canvas_id: z.string().refine(isCanvasId).nullish().catch(null),
    request_id: z.string().max(128).nullish().catch(null),
    quota: z.number().finite().nullish().catch(null),
    result_refs: z.array(z.string().refine(isImageRef)).catch([]),
    created_at: seconds,
    started_at: nullableIso,
    finished_at: nullableIso,
  })
  .refine((v) => v.public_id !== undefined || v.id !== undefined)
  .transform((v): ImageJob => ({
    id: (v.public_id ?? v.id) as string,
    createdAt: toIso(v.created_at),
    kind: v.kind,
    status: v.status,
    failureReason: v.failure_reason ?? null,
    prompt: v.prompt,
    model: v.model,
    size: v.size,
    quality: v.quality,
    count: v.n,
    sourceRef: v.source_ref ?? null,
    canvasId: v.canvas_id ?? null,
    requestId: v.request_id ?? null,
    quota: v.quota ?? null,
    resultRefs: v.result_refs,
    startedAt: v.started_at,
    finishedAt: v.finished_at,
  }))

export type JobDto = z.input<typeof jobSchema>

/** The active jobs: a plain list or `{ items }`. */
export const jobListSchema = z.union([
  lenientList(jobSchema),
  z.object({ items: lenientList(jobSchema) }).transform((v) => v.items),
])

// ------------------------------------------------------------------------------------- links

/** `POST /api/images/links`: the target's source list after the change. */
export const linkResultSchema = z
  .object({
    source_refs: z.array(z.string().refine(isImageRef)).max(IMAGE_MAX_SOURCES),
  })
  .transform((v) => v.source_refs)

/** `GET /api/images/links?refs=…`: every link that touches the refs, grouped by target. */
export const linkListSchema = z
  .object({
    links: lenientList(
      z.object({
        from_ref: z.string().refine(isImageRef),
        to_ref: z.string().refine(isImageRef),
      })
    ),
  })
  .transform((v) => {
    const map: Record<string, string[]> = {}
    for (const link of v.links) {
      const list = (map[link.to_ref] ??= [])
      if (!list.includes(link.from_ref)) list.push(link.from_ref)
    }
    return map as Readonly<Record<string, readonly string[]>>
  })

// ----------------------------------------------------------------------------------- canvases

const canvasName = z
  .string()
  .nullable()
  .transform((name, ctx) => {
    if (name === null) return null
    const checked = validateCanvasName(name)
    if (!checked.ok) {
      ctx.addIssue({ code: 'custom', message: 'invalid canvas name' })
      return z.NEVER
    }
    return checked.name
  })

const canvasShape = {
  id: z.string().refine(isCanvasId),
  name: canvasName.catch(null),
  item_count: z.number().int().nonnegative().max(CANVAS_ITEMS_MAX).catch(0),
  cover_image_ref: z.string().refine(isImageRef).nullish().catch(null),
  created_at: seconds,
  updated_at: seconds,
  last_opened_at: seconds,
  version: z.number().int().positive(),
}

const toCanvasSummary = (v: {
  id: string
  name: string | null
  item_count: number
  cover_image_ref?: string | null
  created_at: number
  updated_at: number
  last_opened_at: number
  version: number
}): CanvasSummary => ({
  id: v.id,
  name: v.name,
  itemCount: v.item_count,
  coverImageId: v.cover_image_ref ?? null,
  createdAt: toIso(v.created_at),
  updatedAt: toIso(v.updated_at),
  lastOpenedAt: toIso(v.last_opened_at),
  version: v.version,
})

export const canvasSummarySchema = z
  .object(canvasShape)
  .transform(toCanvasSummary)

const canvasItemSchema = z
  .object({
    image_ref: z.string().refine(isImageRef),
    x: z.number().nullable(),
    y: z.number().nullable(),
    added_at: seconds,
  })
  .refine(
    (v) =>
      (v.x === null && v.y === null) ||
      (isCanvasCoord(v.x) && isCanvasCoord(v.y))
  )
  .transform((v): CanvasItem => ({
    imageId: v.image_ref,
    x: v.x,
    y: v.y,
    addedAt: toIso(v.added_at),
  }))

/** A canvas with its members: invalid members are skipped, duplicates keep the first. */
export const canvasSchema = z
  .object({ ...canvasShape, items: lenientList(canvasItemSchema) })
  .transform((v): ImageCanvas => {
    const seen = new Set<string>()
    const items: CanvasItem[] = []
    for (const item of v.items) {
      if (items.length >= CANVAS_ITEMS_MAX) break
      if (seen.has(item.imageId)) continue
      seen.add(item.imageId)
      items.push(item)
    }
    return { ...toCanvasSummary(v), itemCount: items.length, items }
  })

export const canvasListSchema = z
  .object({
    items: lenientList(canvasSummarySchema),
    next_cursor: z.string().max(512).nullish().catch(null),
    active_canvas_id: z.string().refine(isCanvasId),
    total: z.number().int().nonnegative(),
  })
  .transform((v): CanvasList => ({
    items: v.items,
    nextCursor: v.next_cursor ?? null,
    activeCanvasId: v.active_canvas_id,
    total: v.total,
  }))

export const canvasEnvelopeSchema = z.object({ canvas: canvasSchema })

/** `PATCH …/canvases/:id`: the renamed canvas without its members. */
export const canvasSummaryEnvelopeSchema = z
  .object({ canvas: canvasSummarySchema })
  .transform((v) => v.canvas)

/** `POST …/canvases/:id/items`: the members that were actually added. */
export const canvasAddedItemsSchema = z
  .object({ items: lenientList(canvasItemSchema) })
  .transform((v) => v.items)

/** `DELETE …/canvases/:id`: the canvas that is active afterwards. */
export const canvasDeletedSchema = z
  .object({ active_canvas_id: z.string().refine(isCanvasId) })
  .transform((v) => v.active_canvas_id)

/** `POST /api/images/canvases` (Clear canvas). */
export const newCanvasSchema = z
  .object({ canvas: canvasSchema, reused: z.boolean().catch(false) })
  .transform((v) => ({ canvas: v.canvas, reused: v.reused }))
