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
import type { TFunction } from 'i18next'

import type { NodeKind } from '../../lib/canvas-view'

export type NodeLabelInput = {
  /** Prompt snippet, or "Uploaded image" for an upload. */
  title: string
  kind: NodeKind
  /** Titles of the images it is linked from, when loaded. */
  parentTitles: readonly string[]
  /** At least one listed source is not available. */
  orphan: boolean
  /** Images linked from this one. */
  edits: number
  final: boolean
  /** 0 for a root. */
  depth: number
}

/**
 * The accessible name of a node's open button: the image and its place in the graph, in words
 * (kind, sources, level, results, final output), so a screen reader hears the lineage without the
 * wires. The title is the prompt snippet (plain text).
 */
export function nodeAriaLabel(t: TFunction, input: NodeLabelInput): string {
  const parts: string[] = []
  const from = input.parentTitles
  if (input.kind === 'upload') parts.push(t('Uploaded image'))
  else if (input.kind === 'sample') parts.push(t('Showcase image'))
  else if (input.kind === 'edited' && from.length === 0) {
    parts.push(t('Edited image'))
  }
  if (from.length === 1) {
    parts.push(t('linked from “{{a}}”', { a: from[0] }))
  } else if (from.length === 2) {
    parts.push(t('linked from “{{a}}” and “{{b}}”', { a: from[0], b: from[1] }))
  } else if (from.length > 2) {
    parts.push(t('linked from {{count}} images', { count: from.length }))
  }
  if (input.orphan) parts.push(t('some linked images are not on this canvas'))
  if (input.depth > 0) parts.push(t('level {{depth}}', { depth: input.depth }))
  if (input.edits > 0) {
    parts.push(t('Images linked from it: {{count}}', { count: input.edits }))
  }
  if (input.final) parts.push(t('final output'))
  const head = t('Open image: {{title}}', { title: input.title })
  return parts.length > 0 ? `${head}. ${parts.join(', ')}` : head
}
