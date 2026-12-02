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
import type { ImageLinkError } from '../../lib/image-links'

/** Which edge of a node a link starts from: `out` (right, "leads to") or `in` (left, "comes from"). */
export type PortSide = 'out' | 'in'

/** What a node is while a link is being made. `idle`: no link in progress. */
export type LinkRole = 'idle' | 'anchor' | 'valid' | 'invalid'

export type LinkState = {
  role: Exclude<LinkRole, 'idle'>
  /** Why an `invalid` node cannot be the other end. */
  error: ImageLinkError | null
}

/** A link being made: from a port drag or from the Link button / `L` key. */
export type PendingLink = {
  /** Node the link starts from. */
  anchor: string
  side: PortSide
  via: 'click' | 'drag'
  /** Pointer in world coordinates (drag only). */
  x: number
  y: number
  /** Pointer at the start, in client px (tells a click on a port from a drag). */
  startX: number
  startY: number
}

/** Stable callbacks the nodes and wires use; one object so the memoised layers never re-render. */
export type CanvasLinkHandlers = {
  /** Link button / `L`: start (or cancel) link mode from this node. */
  begin: (key: string) => void
  /** A node was chosen while link mode is on. */
  pick: (key: string) => void
  /** Press on a port. */
  dragStart: (
    key: string,
    side: PortSide,
    clientX: number,
    clientY: number
  ) => void
  dragMove: (clientX: number, clientY: number) => void
  /** Release: the node under the pointer (if any) is the other end. */
  dragEnd: (clientX: number, clientY: number) => void
  dragCancel: () => void
  /** Remove the link `from → to`. */
  unlink: (fromKey: string, toKey: string) => void
}

/** What a node needs to list and unlink its sources. */
export type SourceItem = { key: string; title: string }
