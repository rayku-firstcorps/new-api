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
import type {
  IMAGE_FAILURE_REASONS,
  IMAGE_FORMATS,
  IMAGE_KINDS,
  IMAGE_SORTS,
  IMAGE_TABS,
} from './constants'

/**
 * Domain types of the images feature (camelCase). The wire shapes (snake_case, as the backend sends
 * them) are the zod schemas in `lib/schemas.ts`, which parse a response straight into these types.
 */

export type ImageKind = (typeof IMAGE_KINDS)[number]
export type ImageFormat = (typeof IMAGE_FORMATS)[number]
export type ImageSort = (typeof IMAGE_SORTS)[number]
export type ImageScope = (typeof IMAGE_TABS)[number]
export type ImageFailureReason = (typeof IMAGE_FAILURE_REASONS)[number]

export type ImageRatio = 'square' | 'landscape' | 'portrait'

/** One image of the library or the showcase. `id` is an `img_…` id or a `tpl_{n}` reference. */
export type GeneratedImage = {
  id: string
  /** The job that made it; `null` for uploads and showcase images. */
  jobId: string | null
  /** ISO UTC. */
  createdAt: string
  model: string
  /** Untrusted text: render as a text node only. */
  prompt: string
  kind: ImageKind
  /** The images this one is linked FROM (an edit starts with its source); at most 8. */
  sourceImageIds: string[]
  size: string
  quality: string
  width: number
  height: number
  format: ImageFormat
  /** Pass through `classifyImageSrc` (SafeImage does) before rendering. */
  thumbUrl: string
  url: string
  bytes: number | null
  favorite: boolean
  /** A showcase (template) image: public, never deletable, no cost, no request. */
  sample: boolean
  /** This image's share of the request's quota; `null` = unknown (shown as a dash, never 0). */
  quota: number | null
  requestId: string | null
}

export type ImagePage = {
  images: GeneratedImage[]
  nextCursor: string | null
  total: number | null
}

export type ImageModelConfig = {
  model: string
  sizes: string[]
  qualities: string[]
  /** 1..4 images per request. */
  maxImages: number
  supportsEdit: boolean
}

/** `GET /api/images/config`. */
export type ImageStudioConfig = {
  models: ImageModelConfig[]
  maxPromptChars: number
  maxUploadBytes: number
  maxImagesPerUser: number
  maxRunningJobs: number
  jobsPerMinute: number
  jobTimeoutSeconds: number
  /** Exact https host names showcase images may use. */
  showcaseHosts: string[]
  /**
   * An admin has bound the group every image request runs in. `false` blocks generating and
   * editing (browsing still works). An older server that does not send it counts as configured.
   */
  generationConfigured: boolean
  /** The bound group's price ratio, for the cost estimate; `null` when unknown. */
  groupRatio: number | null
}

export type ImageParams = {
  model: string
  prompt: string
  size: string
  quality: string
  /** 1..model.maxImages */
  count: number
  /** The image to edit with `prompt` as the instruction (`img_…` or `tpl_…`); `null` = new image. */
  sourceRef: string | null
}

export type ImageJobStatus =
  | 'queued'
  | 'running'
  | 'succeeded'
  | 'failed'
  | 'canceled'

export type ImageJob = {
  id: string
  /** ISO UTC. */
  createdAt: string
  kind: 'generate' | 'edit'
  status: ImageJobStatus
  failureReason: ImageFailureReason | null
  prompt: string
  model: string
  size: string
  quality: string
  count: number
  sourceRef: string | null
  /** The canvas that receives the results (`null` = the user's active canvas at submission). */
  canvasId: string | null
  requestId: string | null
  /** Quota billed for the request; `null` while unknown. */
  quota: number | null
  /** Finished images (fewer than `count` on partial success). */
  resultRefs: string[]
  startedAt: string | null
  finishedAt: string | null
}

/** What `POST /api/images/jobs` takes. `idempotencyKey` stays in memory only. */
export type CreateImageJobInput = ImageParams & {
  idempotencyKey: string
  canvasId: string | null
}

/** Library filters (the gallery page's URL state). */
export type ImageQuery = {
  /** Case-insensitive match on the prompt. */
  q: string
  model: string | null
  kind: ImageKind | null
  favoritesOnly: boolean
  /** `YYYY-MM-DD` (UTC), inclusive; both set or both `null`. */
  from: string | null
  to: string | null
  sort: ImageSort
  /** The image whose details are open (URL only). */
  image: string | null
  /** Showcase or the viewer's own images. NOT a filter. */
  scope: ImageScope
}

export type ImageLinkMap = Readonly<Record<string, readonly string[]>>

export type ImageAccess = 'loading' | 'signed_out' | 'no_quota' | 'ok'
