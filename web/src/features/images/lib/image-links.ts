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
import { IMAGE_MAX_SOURCES } from '../constants'
import type { GeneratedImage, ImageLinkMap } from '../types'

/**
 * Pure, DOM-free rules of the image lineage graph. A link `from → to` says "`to` was made from /
 * is related to `from`"; it is a relationship only (generating or editing still uses one source).
 * The graph is a directed acyclic graph: an image may have several sources (at most
 * `IMAGE_MAX_SOURCES`) and several results. The server re-checks every rule.
 */

export type ImageLinkError =
  | 'link_self'
  | 'link_exists'
  | 'link_cycle'
  | 'link_limit'
  | 'link_missing'

/** The link map of a list of images (images without sources are left out). */
export function linkMapOf(
  images: readonly Pick<GeneratedImage, 'id' | 'sourceImageIds'>[]
): ImageLinkMap {
  const out: Record<string, readonly string[]> = {}
  for (const img of images) {
    if (img.sourceImageIds.length > 0) out[img.id] = [...img.sourceImageIds]
  }
  return out
}

/**
 * Would adding `fromId → toId` close a loop? True when `fromId === toId` or when `fromId` is
 * already reachable from `toId` by following links forward (i.e. `toId` is an ancestor of `fromId`).
 */
export function wouldCreateCycle(
  links: ImageLinkMap,
  fromId: string,
  toId: string
): boolean {
  if (fromId === toId) return true
  // Walk back from `fromId` through its sources: reaching `toId` means `toId` is an ancestor.
  const seen = new Set<string>()
  const stack = [fromId]
  for (let id = stack.pop(); id !== undefined; id = stack.pop()) {
    if (id === toId) return true
    if (seen.has(id)) continue
    seen.add(id)
    for (const src of links[id] ?? []) if (!seen.has(src)) stack.push(src)
  }
  return false
}

/** Checks one new link; the first failing rule wins (self, unknown end, exists, limit, cycle). */
export function checkImageLink(
  links: ImageLinkMap,
  knownIds: ReadonlySet<string>,
  fromId: string,
  toId: string
): { ok: true } | { ok: false; error: ImageLinkError } {
  if (fromId === toId) return { ok: false, error: 'link_self' }
  if (!knownIds.has(fromId) || !knownIds.has(toId)) {
    return { ok: false, error: 'link_missing' }
  }
  const sources = links[toId] ?? []
  if (sources.includes(fromId)) return { ok: false, error: 'link_exists' }
  if (sources.length >= IMAGE_MAX_SOURCES) {
    return { ok: false, error: 'link_limit' }
  }
  if (wouldCreateCycle(links, fromId, toId)) {
    return { ok: false, error: 'link_cycle' }
  }
  return { ok: true }
}

/** A new map with `from` appended to the sources of `to` (unchanged when already there). */
export function addImageLink(
  links: ImageLinkMap,
  fromId: string,
  toId: string
): ImageLinkMap {
  const sources = links[toId] ?? []
  if (sources.includes(fromId)) return links
  return { ...links, [toId]: [...sources, fromId] }
}

/** A new map without `from → to` (the entry goes away with its last source). */
export function removeImageLink(
  links: ImageLinkMap,
  fromId: string,
  toId: string
): ImageLinkMap {
  const sources = links[toId]
  if (!sources || !sources.includes(fromId)) return links
  const rest = sources.filter((id) => id !== fromId)
  const { [toId]: _removed, ...others } = links
  void _removed
  return rest.length > 0 ? { ...others, [toId]: rest } : others
}

/** A new map without any link that starts or ends at `id` (the image was deleted). */
export function removeImageFromLinks(
  links: ImageLinkMap,
  id: string
): ImageLinkMap {
  const out: Record<string, readonly string[]> = {}
  for (const [to, sources] of Object.entries(links)) {
    if (to === id) continue
    const rest = sources.filter((s) => s !== id)
    if (rest.length > 0) out[to] = rest
  }
  return out
}
