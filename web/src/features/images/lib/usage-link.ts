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
import { isImageId } from './ids'

/**
 * The Usage log "View image" link: which log entries may have an image in the gallery, and where
 * the link goes. Pure and DOM-free.
 */

/** Request paths of the image studio's own requests (generate and edit). */
const IMAGE_REQUEST_PATHS: ReadonlySet<string> = new Set([
  '/v1/images/generations',
  '/v1/images/edits',
])

/** Consume logs have type 2. */
const CONSUME_LOG_TYPE = 2

/**
 * Whether a log entry may be the request of one of the viewer's own gallery images: a consume log
 * of an image generation or edit with a request id, written for the signed-in viewer. An
 * administrator looking at somebody else's log never qualifies (images are private to their owner).
 */
export function mayHaveGalleryImage(args: {
  logType: number
  logUserId: number
  viewerId: number | null
  requestPath: string | undefined
  requestId: string
}): boolean {
  if (args.logType !== CONSUME_LOG_TYPE) return false
  if (args.viewerId === null || args.logUserId !== args.viewerId) return false
  if (args.requestId === '') return false
  const path = (args.requestPath ?? '').split('?')[0]
  return IMAGE_REQUEST_PATHS.has(path)
}

/** The gallery search that opens one of the viewer's images, or `null` for an invalid id. */
export function galleryImageSearch(
  imageId: string
): { tab: 'mine'; image: string } | null {
  return isImageId(imageId) ? { tab: 'mine', image: imageId } : null
}
