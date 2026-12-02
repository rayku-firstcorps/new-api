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
/** Public ids: lowercase on purpose (MySQL's default collation is case-insensitive). */
export const IMAGE_ID_RE = /^img_[a-z0-9]{20}$/
/** A showcase template, addressed as `tpl_{id}`. */
export const TEMPLATE_REF_RE = /^tpl_[1-9][0-9]{0,9}$/
export const JOB_ID_RE = /^job_[a-z0-9]{20}$/
export const CANVAS_ID_RE = /^cnv_[a-z0-9]{20}$/

export const IMAGES_PATHS = {
  studio: '/images',
  gallery: '/images/gallery',
} as const

export const IMAGES_API = {
  config: '/api/images/config',
  library: '/api/images',
  delete: '/api/images/delete',
  uploads: '/api/images/uploads',
  jobs: '/api/images/jobs',
  links: '/api/images/links',
  canvases: '/api/images/canvases',
  templates: '/api/image-generation/templates',
} as const

/** Most sources one image can be linked from. */
export const IMAGE_MAX_SOURCES = 8

/** Gallery pages: default size and the server's cap. */
export const IMAGE_PAGE_SIZE = 40
export const IMAGE_PAGE_MAX = 60
export const IMAGE_DELETE_LIMIT = 100
/** Most refs one exact lookup (`?refs=`) takes: a canvas's member limit. */
export const IMAGE_REFS_LOOKUP_MAX = 1000
/** Longest gallery search text; the only free text that reaches the URL. */
export const IMAGE_MAX_Q_LENGTH = 200

/** Canvas limits (the server enforces them; the client uses them for hints). */
export const CANVAS_NAME_MAX = 60
export const IMAGE_CANVASES_MAX = 200
export const IMAGE_CANVASES_NEAR = 180
export const CANVAS_ITEMS_MAX = 1000
export const CANVAS_ADD_MAX = 16
export const CANVAS_POSITIONS_MAX = 1000
export const CANVAS_COORD_MAX = 100_000
export const CANVAS_LIST_LIMIT_DEFAULT = 20
export const CANVAS_LIST_LIMIT_MAX = 50
export const CANVAS_QUERY_MAX = 60
/** History search is debounced this long before it reaches the server. */
export const CANVAS_SEARCH_DEBOUNCE_MS = 250
/** The canvas viewport element; opening a canvas moves focus to it. */
export const CANVAS_VIEWPORT_ID = 'image-canvas-viewport'

/** Image formats the library stores. */
export const IMAGE_FORMATS = ['png', 'jpeg', 'webp'] as const
export const IMAGE_KINDS = ['generate', 'edit', 'upload'] as const
export const IMAGE_SORTS = ['newest', 'oldest'] as const
export const IMAGE_TABS = ['showcase', 'mine'] as const

/** Failure reasons the server stores on a job (data, not error codes). */
export const IMAGE_FAILURE_REASONS = [
  'content_policy',
  'quota_insufficient',
  'upstream_error',
  'timeout',
  'storage_error',
  'interrupted',
  'invalid_response',
  'source_unavailable',
  'model_unavailable',
] as const

/** Gap between two job polls grows from 2s to 5s; see `nextPollDelay`. */
export const IMAGE_POLL_MIN_MS = 2000
export const IMAGE_POLL_MAX_MS = 5000
/** While the tab is hidden nobody watches the result: poll far less often. */
export const IMAGE_POLL_HIDDEN_MS = 15_000

/** At most this many private images are fetched from the server at once. */
export const IMAGE_BLOB_CONCURRENCY = 6
/** Cached blobs of one image stay fresh this long. */
export const IMAGE_BLOB_STALE_MS = 5 * 60 * 1000

/** Machine-readable error codes of the images API (top-level `code`). */
export const IMAGE_ERROR_CODES = [
  'IMAGE_QUOTA_INSUFFICIENT',
  'IMAGE_CONFLICT',
  'IMAGE_CANVAS_FULL',
  'IMAGE_CANVAS_LIMIT',
  'IMAGE_ALREADY_RUNNING',
  'IMAGE_BUSY',
  'IMAGE_LINK_SELF',
  'IMAGE_LINK_DUPLICATE',
  'IMAGE_LINK_CYCLE',
  'IMAGE_LINK_LIMIT',
  'IMAGE_LINK_UNKNOWN',
  'IMAGE_NOT_FOUND',
  'IMAGE_MODULE_DISABLED',
  'IMAGE_INVALID',
  'IMAGE_UNSUPPORTED_FILE',
  'IMAGE_LIMIT',
  'IMAGE_STORAGE_UNAVAILABLE',
  'IMAGE_FILE_TOO_LARGE',
  'IMAGE_INTERNAL',
  'IMAGE_SOURCE_UNSUPPORTED',
  'IMAGE_MODEL_UNPRICED',
  'IMAGE_GROUP_NOT_CONFIGURED',
] as const

/** The composer's own limits (the server enforces them too). */
export const COMPOSER_WIDE_MIN_PX = 640
/** Suggested example prompt of the "Use the API" block: fixed, never the user's text. */
export const API_EXAMPLE_PROMPT =
  'A lighthouse on a cliff at dusk, oil painting'
/** Cap on the pages read to total the current month (60 images each). */
export const IMAGE_SUMMARY_MAX_PAGES = 10
