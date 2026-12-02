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
import {
  getServerErrorSources,
  getServerErrorStatus,
} from '@/lib/server-error-message'

import { IMAGE_ERROR_CODES } from '../constants'
import type { CanvasSummary } from './image-canvases'
import type { ImageLinkError } from './image-links'
import { canvasSummarySchema } from './schemas'

export type ImageErrorCode = (typeof IMAGE_ERROR_CODES)[number]

/**
 * The machine-readable `IMAGE_*` code of a failed images request (top-level `code` of the
 * response, which axios keeps on `response.data`), or `null`. Other errors never match.
 */
export function imageErrorCode(error: unknown): ImageErrorCode | null {
  for (const source of getServerErrorSources(error)) {
    const code = source.code
    if (
      typeof code === 'string' &&
      (IMAGE_ERROR_CODES as readonly string[]).includes(code)
    ) {
      return code as ImageErrorCode
    }
  }
  return null
}

const LINK_ERRORS: Partial<Record<ImageErrorCode, ImageLinkError>> = {
  IMAGE_LINK_SELF: 'link_self',
  IMAGE_LINK_DUPLICATE: 'link_exists',
  IMAGE_LINK_CYCLE: 'link_cycle',
  IMAGE_LINK_LIMIT: 'link_limit',
  IMAGE_LINK_UNKNOWN: 'link_missing',
}

/** The lineage rule a rejected link request broke, or `null` for any other failure. */
export function linkErrorOf(error: unknown): ImageLinkError | null {
  const code = imageErrorCode(error)
  return code ? (LINK_ERRORS[code] ?? null) : null
}

/**
 * Whether the images module is unavailable (turned off, or the page is not served): the pages
 * show the regular "not found" page instead of an error.
 */
export function isModuleUnavailable(error: unknown): boolean {
  if (imageErrorCode(error) === 'IMAGE_MODULE_DISABLED') return true
  const status = getServerErrorStatus(error)
  return status === 403 || status === 404
}

/**
 * The server's current version of a canvas when a write lost the race (`IMAGE_CONFLICT` carries
 * it as `current`), or `null` for any other failure.
 */
export function canvasConflictOf(error: unknown): CanvasSummary | null {
  if (imageErrorCode(error) !== 'IMAGE_CONFLICT') return null
  for (const source of getServerErrorSources(error)) {
    const parsed = canvasSummarySchema.safeParse(source.current)
    if (parsed.success) return parsed.data
  }
  return null
}
