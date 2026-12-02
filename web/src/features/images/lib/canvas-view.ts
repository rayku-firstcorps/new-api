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
import type { GeneratedImage, ImageJob, ImageLinkMap } from '../types'
import type { CanvasItem, CanvasPositionPatch } from './image-canvases'
import { PROMPT_LABEL_CHARS, promptSnippet } from './image-gallery'
import type { CanvasPositions } from './image-graph'

/**
 * Pure helpers of the studio canvas view: what a node is, which jobs belong to the open canvas,
 * how links replace an image's sources and how unsaved moves overlay the saved positions. No
 * React, no strings (the components own the wording).
 */

export type NodeKind = 'upload' | 'sample' | 'edited' | 'generated'

export function nodeKindOf(
  image: Pick<GeneratedImage, 'kind' | 'sample'>
): NodeKind {
  if (image.kind === 'upload') return 'upload'
  if (image.sample) return 'sample'
  return image.kind === 'edit' ? 'edited' : 'generated'
}

/**
 * The short name of an image node: its prompt snippet, or `fallback` for an upload or an image
 * without a prompt. Plain text only (accessible names, text nodes, live messages), never a toast.
 */
export function nodeTitle(
  image: Pick<GeneratedImage, 'kind' | 'prompt'>,
  fallback: string
): string {
  if (image.kind === 'upload') return fallback
  return promptSnippet(image.prompt, PROMPT_LABEL_CHARS) || fallback
}

/**
 * The images with their sources taken from the link map. Links are global and the map is the
 * whole truth once it has loaded (an unlinked source must not come back from the image's own
 * list), so an image without an entry has no sources. While the map is still loading the images
 * keep their own list.
 */
export function withLinkSources(
  images: readonly GeneratedImage[],
  links: ImageLinkMap | undefined
): GeneratedImage[] {
  if (links === undefined) return [...images]
  return images.map((image) => {
    const sources = (links[image.id] ?? []).filter((s) => s !== image.id)
    const same =
      sources.length === image.sourceImageIds.length &&
      sources.every((s, i) => s === image.sourceImageIds[i])
    return same ? image : { ...image, sourceImageIds: sources }
  })
}

/**
 * The loaded images that are members, in member order, plus the member refs that have no loaded
 * image (deleted or not visible: the canvas skips them and may mention the count).
 */
export function membersOf<T extends { id: string }>(
  memberIds: readonly string[],
  images: readonly T[]
): { images: T[]; missingIds: string[] } {
  const byId = new Map<string, T>()
  for (const image of images) if (!byId.has(image.id)) byId.set(image.id, image)
  const found: T[] = []
  const missingIds: string[] = []
  for (const id of memberIds) {
    const image = byId.get(id)
    if (image) found.push(image)
    else missingIds.push(id)
  }
  return { images: found, missingIds }
}

/** Same length and the same objects in the same order (keeps a derived list's identity stable). */
export function sameList<T>(a: readonly T[], b: readonly T[]): boolean {
  return a.length === b.length && a.every((item, i) => item === b[i])
}

/**
 * The jobs whose result lands on `canvasId`: the ones submitted for it and the ones submitted
 * without a canvas (the server then used the canvas that was active, which is this one while the
 * page is open).
 */
export function jobsForCanvas(
  jobs: readonly ImageJob[],
  canvasId: string | null
): ImageJob[] {
  if (canvasId === null) return []
  return jobs.filter(
    (job) => job.canvasId === null || job.canvasId === canvasId
  )
}

// -------------------------------------------------------------------------------- positions

/** An unsaved move: a position, or `null` for "back to the automatic place". */
export type PositionOverride = readonly [number, number] | null
export type PositionOverrides = ReadonlyMap<string, PositionOverride>

/** Saved positions with the unsaved moves on top (a `null` move drops the saved position). */
export function overlayPositions(
  saved: CanvasPositions,
  overrides: PositionOverrides
): CanvasPositions {
  if (overrides.size === 0) return saved
  const out: CanvasPositions = { ...saved }
  for (const [id, move] of overrides) {
    if (move === null) delete out[id]
    else out[id] = [move[0], move[1]]
  }
  return out
}

/** The request patches of a batch of moves. */
export function patchesOfMoves(
  moves: ReadonlyMap<string, PositionOverride>
): CanvasPositionPatch[] {
  return [...moves].map(([imageId, move]) => ({
    imageId,
    x: move === null ? null : move[0],
    y: move === null ? null : move[1],
  }))
}

const sameMove = (
  a: PositionOverride | undefined,
  b: PositionOverride | undefined
) => {
  if (a === undefined || b === undefined) return a === b
  if (a === null || b === null) return a === b
  return a[0] === b[0] && a[1] === b[1]
}

/**
 * Drops the overrides that a finished save covered. An id moved again since the batch left keeps
 * its newer override.
 */
export function settleOverrides(
  current: PositionOverrides,
  batch: ReadonlyMap<string, PositionOverride>
): PositionOverrides {
  let next: Map<string, PositionOverride> | null = null
  for (const [id, move] of batch) {
    if (!current.has(id) || !sameMove(current.get(id), move)) continue
    next ??= new Map(current)
    next.delete(id)
  }
  return next ?? current
}

/** Overrides without the images that left the canvas. */
export function dropOverrides(
  current: PositionOverrides,
  ids: readonly string[]
): PositionOverrides {
  if (!ids.some((id) => current.has(id))) return current
  const next = new Map(current)
  for (const id of ids) next.delete(id)
  return next
}

/** Every member that has a saved position (what "Tidy up" sends back to the automatic place). */
export function movedItems(items: readonly CanvasItem[]): CanvasItem[] {
  return items.filter((item) => item.x !== null && item.y !== null)
}
