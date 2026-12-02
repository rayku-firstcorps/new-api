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
import { CANVAS_COORD_MAX, CANVAS_POSITIONS_MAX } from '../constants'
import type { GeneratedImage, ImageJob } from '../types'

/**
 * Pure, DOM-free logic of the Images canvas: the directed acyclic graph of linked images, the
 * automatic left-to-right layout, wires and viewport maths. No React and no strings (copy lives with the canvas components).
 *
 * A node is an image; a wire runs from each id in `sourceImageIds` to the image that lists it. An
 * image may have several sources and several derived images (a network, not a tree). A node with at
 * least one source and no derived image is a *final output* (a sink). Pending jobs hang off their
 * source image as ghost nodes.
 */

// ------------------------------------------------------------------------------------ geometry

/** Fixed node box (px, world units). */
export const NODE_W = 260
export const NODE_H = 104
/** Gap between columns (where the wires run) and between rows. */
export const GAP_X = 96
export const GAP_Y = 20
/** Extra vertical space between two linked groups. */
export const GROUP_GAP = 56
/** Standalone images are packed in a grid this many columns wide, after the groups. */
export const STANDALONE_COLUMNS = 4
export const STANDALONE_GAP_X = 24
export const STANDALONE_GAP_Y = 16
/** Alt+Arrow moves a node by this many world px. */
export const NODE_MOVE_STEP = 24

export type Point = { x: number; y: number }
export type Rect = { x: number; y: number; width: number; height: number }

// ------------------------------------------------------------------------------------- graph

/** Key prefix of ghost nodes (pending / failed jobs); image keys are `img_…` ids. */
export const GHOST_PREFIX = 'job:'
export const ghostKey = (jobId: string): string => `${GHOST_PREFIX}${jobId}`

type NodeBase = {
  /** `img_…` id for images, `job:job_…` for ghosts. */
  key: string
  /** Keys of the nodes this one is linked from, in `sourceImageIds` order (available ones only). */
  parentKeys: string[]
  /** Ordered by `createdAt`, then key. */
  childKeys: string[]
  /** Longest path from any root (0 for a root): every wire runs from a lower to a higher depth. */
  depth: number
  /** Key of the first root of this node's connected group. */
  groupId: string
  /** Every node this one derives from (parents, their parents, …). */
  ancestors: ReadonlySet<string>
  /** No parents. */
  isRoot: boolean
  /** At least one parent and no children: the end of a wire (a sink). */
  isFinal: boolean
  /** At least one listed source is not available (not loaded, itself, or a link that closed a cycle). */
  orphan: boolean
  /** Nodes derived from this one, directly or not (real and ghost). */
  descendants: number
  /** An image with no parents and no children (hidden by "Linked only"). */
  standalone: boolean
  /** Epoch ms of `createdAt` (0 when unparseable). */
  time: number
}

export type ImageGraphNode = NodeBase & {
  type: 'image'
  image: GeneratedImage
  job: null
}
export type GhostGraphNode = NodeBase & {
  type: 'ghost'
  image: null
  job: ImageJob
}
export type GraphNode = ImageGraphNode | GhostGraphNode

export type GraphGroup = {
  /** Key of the first root. */
  id: string
  /** `linked`: more than one node. `single`: one node, laid out in the grid. */
  kind: 'linked' | 'single'
  /** Depth-first from the roots, each node once. */
  keys: string[]
  /** Newest `createdAt` (ms) in the group. */
  newest: number
}

export type GraphEdge = { id: string; fromKey: string; toKey: string }

export type CanvasGraph = {
  /** DOM order: group by group depth-first, then the single nodes in grid order. */
  nodes: GraphNode[]
  byKey: ReadonlyMap<string, GraphNode>
  groups: GraphGroup[]
  edges: GraphEdge[]
  /** Groups with at least one link (real or pending). */
  groupCount: number
  /** Real images (ghosts excluded). */
  imageCount: number
}

export const edgeId = (fromKey: string, toKey: string): string =>
  `${fromKey}>${toKey}`

const timeOf = (iso: string): number => {
  const t = Date.parse(iso)
  return Number.isFinite(t) ? t : 0
}

const cmpStr = (a: string, b: string): number => {
  if (a < b) return -1
  return a > b ? 1 : 0
}

/** Pending (queued / running) and failed jobs get a ghost node; settled ones are in the gallery. */
export const isGhostJob = (job: Pick<ImageJob, 'status'>): boolean =>
  job.status === 'queued' || job.status === 'running' || job.status === 'failed'

type Entry = {
  key: string
  time: number
  parents: string[]
  orphan: boolean
  image?: GeneratedImage
  job?: ImageJob
}

/** `sourceImageIds` of an image, defensively (old data may lack the field). */
const sourcesOf = (
  img: Pick<GeneratedImage, 'sourceImageIds'>
): readonly string[] =>
  Array.isArray(img.sourceImageIds) ? img.sourceImageIds : []

/**
 * Builds the graph. An image's parents are the images in `sourceImageIds` that are in `images`
 * (duplicates ignored); a listed source that is not available flags the node (`orphan`) but is not an
 * edge; a self reference or an edge that closes a cycle is dropped (and flags its target). `jobs`
 * adds ghost nodes (see `isGhostJob`): a job editing a listed gallery image hangs off it, every
 * other job is a ghost root.
 */
export function buildCanvasGraph(
  images: readonly GeneratedImage[],
  jobs: readonly ImageJob[] = []
): CanvasGraph {
  const imgs = new Map<string, GeneratedImage>()
  for (const img of images) if (!imgs.has(img.id)) imgs.set(img.id, img)
  const ordered = [...imgs.values()].sort(
    (a, b) => timeOf(a.createdAt) - timeOf(b.createdAt) || cmpStr(a.id, b.id)
  )

  const entries = new Map<string, Entry>()
  for (const img of ordered) {
    const parents: string[] = []
    let orphan = false
    for (const src of sourcesOf(img)) {
      if (src === img.id || !imgs.has(src)) orphan = true
      else if (!parents.includes(src)) parents.push(src)
    }
    entries.set(img.id, {
      key: img.id,
      time: timeOf(img.createdAt),
      parents,
      orphan,
      image: img,
    })
  }
  const seenJobs = new Set<string>()
  for (const job of jobs) {
    if (!isGhostJob(job) || seenJobs.has(job.id)) continue
    seenJobs.add(job.id)
    const p =
      job.sourceRef !== null && imgs.has(job.sourceRef) ? job.sourceRef : null
    const key = ghostKey(job.id)
    entries.set(key, {
      key,
      time: timeOf(job.createdAt),
      parents: p === null ? [] : [p],
      orphan: false,
      job,
    })
  }

  breakCycles(entries)

  const children = new Map<string, string[]>()
  for (const e of entries.values()) {
    for (const p of e.parents) {
      const list = children.get(p)
      if (list) list.push(e.key)
      else children.set(p, [e.key])
    }
  }
  const timeByKey = (k: string): number => entries.get(k)?.time ?? 0
  for (const list of children.values()) {
    list.sort((a, b) => timeByKey(a) - timeByKey(b) || cmpStr(a, b))
  }

  // Depth (longest path from a root) and ancestors, memoised over the (now acyclic) graph.
  const depth = new Map<string, number>()
  const ancestors = new Map<string, Set<string>>()
  const resolve = (key: string): void => {
    // Iterative post-order so deep chains never overflow the stack.
    const stack: string[] = [key]
    while (stack.length > 0) {
      const k = stack.at(-1) as string
      if (depth.has(k)) {
        stack.pop()
        continue
      }
      const e = entries.get(k) as Entry
      const pending = e.parents.filter((p) => !depth.has(p))
      if (pending.length > 0) {
        stack.push(...pending)
        continue
      }
      let d = 0
      const anc = new Set<string>()
      for (const p of e.parents) {
        d = Math.max(d, (depth.get(p) as number) + 1)
        anc.add(p)
        for (const a of ancestors.get(p) as Set<string>) anc.add(a)
      }
      depth.set(k, d)
      ancestors.set(k, anc)
      stack.pop()
    }
  }
  for (const k of entries.keys()) resolve(k)

  const below = new Map<string, number>()
  for (const anc of ancestors.values()) {
    for (const a of anc) below.set(a, (below.get(a) ?? 0) + 1)
  }

  // Connected groups (undirected), the first root of each names it.
  const groupOf = new Map<string, string>()
  const members = new Map<string, string[]>()
  for (const e of entries.values()) {
    if (groupOf.has(e.key)) continue
    const comp: string[] = []
    const queue = [e.key]
    groupOf.set(e.key, '')
    while (queue.length > 0) {
      const k = queue.shift() as string
      comp.push(k)
      const next = [
        ...(entries.get(k) as Entry).parents,
        ...(children.get(k) ?? []),
      ]
      for (const n of next) {
        if (!groupOf.has(n)) {
          groupOf.set(n, '')
          queue.push(n)
        }
      }
    }
    const inOrder = new Set(comp)
    const ids = [...entries.keys()].filter((k) => inOrder.has(k))
    const root =
      ids.find((k) => (entries.get(k) as Entry).parents.length === 0) ??
      (ids[0] as string)
    for (const k of ids) groupOf.set(k, root)
    members.set(root, ids)
  }

  const nodes = new Map<string, GraphNode>()
  for (const e of entries.values()) {
    const kids = children.get(e.key) ?? []
    const base: NodeBase = {
      key: e.key,
      parentKeys: [...e.parents],
      childKeys: kids,
      depth: depth.get(e.key) ?? 0,
      groupId: groupOf.get(e.key) ?? e.key,
      ancestors: ancestors.get(e.key) ?? new Set<string>(),
      isRoot: e.parents.length === 0,
      isFinal:
        e.image !== undefined && e.parents.length > 0 && kids.length === 0,
      orphan: e.orphan,
      descendants: below.get(e.key) ?? 0,
      standalone:
        e.image !== undefined && e.parents.length === 0 && kids.length === 0,
      time: e.time,
    }
    nodes.set(
      e.key,
      e.image !== undefined
        ? { ...base, type: 'image', image: e.image, job: null }
        : { ...base, type: 'ghost', image: null, job: e.job as ImageJob }
    )
  }

  const groupsAll: GraphGroup[] = []
  for (const [root, ids] of members) {
    // Depth-first from the roots (oldest first), each node once: Tab follows the links.
    const keys: string[] = []
    const seen = new Set<string>()
    const walk = (start: string): void => {
      const stack = [start]
      while (stack.length > 0) {
        const k = stack.pop() as string
        if (seen.has(k)) continue
        seen.add(k)
        keys.push(k)
        const kids = children.get(k) ?? []
        for (let i = kids.length - 1; i >= 0; i--) stack.push(kids[i] as string)
      }
    }
    for (const k of ids) {
      if ((entries.get(k) as Entry).parents.length === 0) walk(k)
    }
    for (const k of ids) walk(k)
    groupsAll.push({
      id: root,
      kind: keys.length > 1 ? 'linked' : 'single',
      keys,
      newest: keys.reduce((m, k) => Math.max(m, timeByKey(k)), 0),
    })
  }

  const linked = groupsAll.filter((t) => t.kind === 'linked')
  linked.sort((a, b) => b.newest - a.newest || cmpStr(a.id, b.id))
  // Grid order: pending / failed ghosts first (a new generation appears where its image will be),
  // then standalone images, newest first.
  const singles = groupsAll.filter((t) => t.kind === 'single')
  singles.sort((a, b) => {
    const ga = a.id.startsWith(GHOST_PREFIX) ? 0 : 1
    const gb = b.id.startsWith(GHOST_PREFIX) ? 0 : 1
    return ga - gb || b.newest - a.newest || cmpStr(a.id, b.id)
  })
  const groups = [...linked, ...singles]
  const list = groups
    .flatMap((t) => t.keys)
    .map((k) => nodes.get(k))
    .filter((n): n is GraphNode => n !== undefined)

  const edges: GraphEdge[] = []
  for (const e of entries.values()) {
    for (const p of e.parents) {
      edges.push({ id: edgeId(p, e.key), fromKey: p, toKey: e.key })
    }
  }

  return {
    nodes: list,
    byKey: nodes,
    groups,
    edges,
    groupCount: linked.length,
    imageCount: imgs.size,
  }
}

/**
 * Removes every edge that closes a cycle (the back edges of a depth-first search that starts at the
 * roots, in a stable order) and flags the node it pointed to. Mutates `entries`.
 */
function breakCycles(entries: Map<string, Entry>): void {
  const kids = new Map<string, string[]>()
  for (const e of entries.values()) {
    for (const p of e.parents) {
      const list = kids.get(p)
      if (list) list.push(e.key)
      else kids.set(p, [e.key])
    }
  }
  const state = new Map<string, 1 | 2>() // 1 = on the stack, 2 = done
  const starts = [
    ...[...entries.values()].filter((e) => e.parents.length === 0),
    ...[...entries.values()].filter((e) => e.parents.length > 0),
  ]
  for (const start of starts) {
    if (state.has(start.key)) continue
    const stack: { key: string; next: number }[] = [{ key: start.key, next: 0 }]
    state.set(start.key, 1)
    while (stack.length > 0) {
      const top = stack.at(-1) as { key: string; next: number }
      const list = kids.get(top.key) ?? []
      if (top.next >= list.length) {
        state.set(top.key, 2)
        stack.pop()
        continue
      }
      const child = list[top.next++] as string
      const s = state.get(child)
      if (s === 1) {
        const target = entries.get(child) as Entry
        target.parents = target.parents.filter((p) => p !== top.key)
        target.orphan = true
      } else if (s === undefined) {
        state.set(child, 1)
        stack.push({ key: child, next: 0 })
      }
    }
  }
}

/** Loaded images in canvas order (group by group, depth-first): for the detail dialog's prev / next. */
export function orderedImages(graph: CanvasGraph): GeneratedImage[] {
  const out: GeneratedImage[] = []
  for (const n of graph.nodes) if (n.image !== null) out.push(n.image)
  return out
}

/** The node itself, everything it derives from, and the wires among them (for highlighting). */
export function lineageOf(
  graph: CanvasGraph,
  key: string | null
): { nodes: ReadonlySet<string>; edges: ReadonlySet<string> } {
  const node = key === null ? undefined : graph.byKey.get(key)
  if (!node || node.ancestors.size === 0) {
    return { nodes: new Set(), edges: new Set() }
  }
  const nodes = new Set<string>(node.ancestors)
  nodes.add(node.key)
  const edges = new Set<string>()
  for (const e of graph.edges) {
    if (nodes.has(e.toKey) && nodes.has(e.fromKey)) edges.add(e.id)
  }
  return { nodes, edges }
}

// ------------------------------------------------------------------------------------ layout

export const PITCH_X = NODE_W + GAP_X
export const PITCH_Y = NODE_H + GAP_Y

export type LayoutOptions = {
  /** Lay out standalone images in the grid (default true); ghost roots always are. */
  includeStandalone?: boolean
}

const mean = (xs: readonly number[]): number =>
  xs.reduce((s, v) => s + v, 0) / xs.length

/**
 * Closest non-overlapping y for a column: keeps the order and a gap of `PITCH_Y` while moving every
 * node as little as possible towards `desired` (isotonic regression by pooling adjacent violators).
 */
function packColumn(desired: readonly number[]): number[] {
  const blocks: { sum: number; count: number }[] = []
  desired.forEach((d, i) => {
    blocks.push({ sum: d - i * PITCH_Y, count: 1 })
    while (blocks.length > 1) {
      const b = blocks.at(-1) as { sum: number; count: number }
      const a = blocks.at(-2) as { sum: number; count: number }
      if (a.sum / a.count <= b.sum / b.count) break
      blocks.splice(blocks.length - 2, 2, {
        sum: a.sum + b.sum,
        count: a.count + b.count,
      })
    }
  })
  const out: number[] = []
  for (const b of blocks) {
    for (let j = 0; j < b.count; j++) {
      out.push(b.sum / b.count + out.length * PITCH_Y)
    }
  }
  return out
}

const ORDER_SWEEPS = 4
const PLACE_ROUNDS = 3

/**
 * Positions (x = depth column, y from 0) of one linked group: nodes inside a column are ordered by
 * the barycentre of their neighbours (a few deterministic down / up sweeps) to shorten wires and
 * reduce crossings, then placed near the vertical centre of their parents / children without
 * overlapping.
 */
function layoutGroup(
  graph: CanvasGraph,
  group: GraphGroup
): Map<string, Point> {
  const cols: string[][] = []
  for (const k of group.keys) {
    const n = graph.byKey.get(k)
    if (!n) continue
    ;(cols[n.depth] ??= []).push(k)
  }
  for (let d = 0; d < cols.length; d++) cols[d] ??= []

  const rel = new Map<string, number>()
  const index = (): void => {
    for (const col of cols) {
      col.forEach((k, i) => rel.set(k, (i + 0.5) / col.length))
    }
  }
  index()
  const sortBy = (
    col: string[],
    pick: (n: GraphNode) => readonly string[]
  ): void => {
    const keyed = col.map((k, i) => {
      const nb = pick(graph.byKey.get(k) as GraphNode)
      return {
        k,
        i,
        b:
          nb.length > 0
            ? mean(nb.map((x) => rel.get(x) ?? 0))
            : (rel.get(k) ?? 0),
      }
    })
    keyed.sort((a, b) => a.b - b.b || a.i - b.i)
    keyed.forEach((e, i) => {
      col[i] = e.k
    })
    index()
  }
  for (let s = 0; s < ORDER_SWEEPS; s++) {
    for (let d = 1; d < cols.length; d++) {
      sortBy(cols[d] as string[], (n) => n.parentKeys)
    }
    for (let d = cols.length - 2; d >= 0; d--) {
      sortBy(cols[d] as string[], (n) => n.childKeys)
    }
  }

  const y = new Map<string, number>()
  for (const col of cols) col.forEach((k, i) => y.set(k, i * PITCH_Y))
  const place = (
    col: readonly string[],
    pick: (n: GraphNode) => readonly string[]
  ): void => {
    const desired = col.map((k) => {
      const nb = pick(graph.byKey.get(k) as GraphNode)
      return nb.length > 0
        ? mean(nb.map((x) => y.get(x) ?? 0))
        : (y.get(k) ?? 0)
    })
    packColumn(desired).forEach((v, i) => y.set(col[i] as string, v))
  }
  for (let r = 0; r < PLACE_ROUNDS; r++) {
    for (let d = 1; d < cols.length; d++) {
      place(cols[d] as string[], (n) => n.parentKeys)
    }
    for (let d = cols.length - 2; d >= 0; d--) {
      place(cols[d] as string[], (n) => n.childKeys)
    }
  }

  let top = Infinity
  for (const v of y.values()) top = Math.min(top, v)
  const out = new Map<string, Point>()
  cols.forEach((col, d) => {
    for (const k of col) {
      out.set(k, { x: d * PITCH_X, y: (y.get(k) ?? 0) - top })
    }
  })
  return out
}

/**
 * Tidy left-to-right layout: column = depth, ordered and placed per linked group (see
 * `layoutGroup`), groups stacked with `GROUP_GAP`, plus the grid of single nodes (running jobs
 * first, then standalone images, newest first).
 *
 * The block with the most recent activity goes on top: the grid when the newest thing is a
 * standalone image or a running generation, the groups when it is a link or an edit. So what the user
 * just asked for always shows up at the top of the canvas, and a finished generation replaces its
 * ghost node in place. Pure and deterministic: the same graph always gives the same positions.
 */
export function autoLayout(
  graph: CanvasGraph,
  opts: LayoutOptions = {}
): Map<string, Point> {
  const includeStandalone = opts.includeStandalone ?? true

  const groupPos = new Map<string, Point>()
  let cursor = 0
  let groupsNewest = -Infinity
  for (const group of graph.groups) {
    if (group.kind !== 'linked') continue
    const local = layoutGroup(graph, group)
    let bottom = 0
    for (const [key, p] of local) {
      groupPos.set(key, { x: p.x, y: p.y + cursor })
      bottom = Math.max(bottom, p.y + NODE_H)
    }
    cursor += bottom + GROUP_GAP
    groupsNewest = Math.max(groupsNewest, group.newest)
  }
  const groupsHeight = groupPos.size > 0 ? cursor - GROUP_GAP : 0

  // Grid of single nodes, from y = 0. A running job is always the newest thing on the canvas.
  const gridPos = new Map<string, Point>()
  let gridNewest = -Infinity
  for (const group of graph.groups) {
    if (group.kind !== 'single') continue
    const node = graph.byKey.get(group.id)
    if (!node) continue
    if (node.type === 'image' && !includeStandalone) continue
    const i = gridPos.size
    gridPos.set(group.id, {
      x: (i % STANDALONE_COLUMNS) * (NODE_W + STANDALONE_GAP_X),
      y: Math.floor(i / STANDALONE_COLUMNS) * (NODE_H + STANDALONE_GAP_Y),
    })
    gridNewest =
      node.type === 'ghost' ? Infinity : Math.max(gridNewest, group.newest)
  }
  const gridRows = Math.ceil(gridPos.size / STANDALONE_COLUMNS)
  const gridHeight =
    gridRows > 0 ? gridRows * NODE_H + (gridRows - 1) * STANDALONE_GAP_Y : 0

  const gridFirst = gridPos.size > 0 && gridNewest > groupsNewest
  const [top, topHeight, bottom] = gridFirst
    ? [gridPos, gridHeight, groupPos]
    : [groupPos, groupsHeight, gridPos]
  const offset = top.size > 0 ? topHeight + GROUP_GAP : 0
  const pos = new Map<string, Point>(top)
  for (const [key, p] of bottom) pos.set(key, { x: p.x, y: p.y + offset })
  return pos
}

/** Saved override first, the automatic position otherwise. Ghost nodes are never overridden. */
export function effectivePositions(
  auto: ReadonlyMap<string, Point>,
  saved: Readonly<Record<string, readonly [number, number]>>
): Map<string, Point> {
  const out = new Map<string, Point>()
  for (const [key, p] of auto) {
    const s =
      !key.startsWith(GHOST_PREFIX) && Object.hasOwn(saved, key)
        ? saved[key]
        : undefined
    out.set(key, s ? { x: s[0], y: s[1] } : p)
  }
  return out
}

/** Bounding box of the node boxes at `positions` (`null` when there are none). */
export function boundsOf(positions: ReadonlyMap<string, Point>): Rect | null {
  let minX = Infinity
  let minY = Infinity
  let maxX = -Infinity
  let maxY = -Infinity
  for (const p of positions.values()) {
    minX = Math.min(minX, p.x)
    minY = Math.min(minY, p.y)
    maxX = Math.max(maxX, p.x + NODE_W)
    maxY = Math.max(maxY, p.y + NODE_H)
  }
  if (!Number.isFinite(minX)) return null
  return { x: minX, y: minY, width: maxX - minX, height: maxY - minY }
}

// -------------------------------------------------------------------------------------- wires

const r1 = (n: number): number => Math.round(n * 10) / 10

/** Right-centre of a node box (its output port). */
export const outPoint = (p: Point): Point => ({
  x: p.x + NODE_W,
  y: p.y + NODE_H / 2,
})
/** Left-centre of a node box (its input port). */
export const inPoint = (p: Point): Point => ({ x: p.x, y: p.y + NODE_H / 2 })

/** Control-point offset of a wire between `a` and `b`. */
const wireDx = (a: Point, b: Point): number =>
  Math.max(40, Math.abs(b.x - a.x) / 2)

/** Cubic Bézier path data from the source's right-centre to the target's left-centre. */
export function edgePath(from: Point, to: Point): string {
  return pathBetween(outPoint(from), inPoint(to))
}

/** Same curve between two arbitrary points (a wire being dragged from a port to the pointer). */
export function pathBetween(a: Point, b: Point): string {
  const dx = wireDx(a, b)
  return `M ${r1(a.x)} ${r1(a.y)} C ${r1(a.x + dx)} ${r1(a.y)}, ${r1(b.x - dx)} ${r1(b.y)}, ${r1(b.x)} ${r1(b.y)}`
}

/** Point of the wire at t = 0.5 (where its "Unlink" button sits). */
export function wireMid(a: Point, b: Point): Point {
  const dx = wireDx(a, b)
  return {
    x: r1((a.x + 3 * (a.x + dx) + 3 * (b.x - dx) + b.x) / 8),
    y: r1((a.y + 3 * a.y + 3 * b.y + b.y) / 8),
  }
}

export type EdgeGeometry = GraphEdge & {
  d: string
  from: Point
  to: Point
  mid: Point
}

/** Wires between the nodes that both have a position (hidden nodes have none). */
export function edgeGeometry(
  graph: CanvasGraph,
  positions: ReadonlyMap<string, Point>
): EdgeGeometry[] {
  const out: EdgeGeometry[] = []
  for (const e of graph.edges) {
    const p = positions.get(e.fromKey)
    const c = positions.get(e.toKey)
    if (!p || !c) continue
    const from = outPoint(p)
    const to = inPoint(c)
    out.push({
      ...e,
      d: pathBetween(from, to),
      from,
      to,
      mid: wireMid(from, to),
    })
  }
  return out
}

// ------------------------------------------------------------------------------------ viewport

/** `screen = world * k + (x, y)`. */
export type Viewport = { x: number; y: number; k: number }

export const MIN_ZOOM = 0.2
export const MAX_ZOOM = 2
export const ZOOM_STEP = 1.25
export const FIT_PADDING = 48
export const DEFAULT_VIEWPORT: Viewport = { x: 0, y: 0, k: 1 }

export const clampZoom = (k: number): number =>
  Number.isFinite(k) ? Math.min(MAX_ZOOM, Math.max(MIN_ZOOM, k)) : 1

export const worldToScreen = (vp: Viewport, p: Point): Point => ({
  x: p.x * vp.k + vp.x,
  y: p.y * vp.k + vp.y,
})

export const screenToWorld = (vp: Viewport, p: Point): Point => ({
  x: (p.x - vp.x) / vp.k,
  y: (p.y - vp.y) / vp.k,
})

/** Sets the zoom to `k` (clamped) keeping the world point under the screen point `at` fixed. */
export function zoomAt(vp: Viewport, k: number, at: Point): Viewport {
  const next = clampZoom(k)
  const world = screenToWorld(vp, at)
  return { k: next, x: at.x - world.x * next, y: at.y - world.y * next }
}

/** Multiplies the zoom by `factor` around `at`. */
export const zoomByAt = (vp: Viewport, factor: number, at: Point): Viewport =>
  zoomAt(vp, vp.k * factor, at)

export const panBy = (vp: Viewport, dx: number, dy: number): Viewport => ({
  ...vp,
  x: vp.x + dx,
  y: vp.y + dy,
})

/**
 * The viewport that shows `bounds` entirely, centred, inside a `size` viewport with `padding` on
 * every side. Never zooms in beyond 100% (a single node does not fill the screen).
 */
export function fitToBounds(
  bounds: Rect | null,
  size: { width: number; height: number },
  padding = FIT_PADDING
): Viewport {
  if (
    !bounds ||
    bounds.width <= 0 ||
    bounds.height <= 0 ||
    size.width <= 0 ||
    size.height <= 0
  ) {
    return { ...DEFAULT_VIEWPORT, x: padding, y: padding }
  }
  const availW = Math.max(1, size.width - padding * 2)
  const availH = Math.max(1, size.height - padding * 2)
  const k = clampZoom(
    Math.min(availW / bounds.width, availH / bounds.height, 1)
  )
  return {
    k,
    x: (size.width - bounds.width * k) / 2 - bounds.x * k,
    y: (size.height - bounds.height * k) / 2 - bounds.y * k,
  }
}

// ---------------------------------------------------------------------------------- coordinates

/** Saved positions are capped; coordinates are bounded to keep nodes reachable. */
export const CANVAS_MAX_POSITIONS = CANVAS_POSITIONS_MAX
export const CANVAS_COORD_LIMIT = CANVAS_COORD_MAX

export type CanvasPositions = Record<string, [number, number]>

/** Clamps a dragged position into the saved range. */
export const clampCoord = (n: number): number =>
  Number.isFinite(n)
    ? Math.max(-CANVAS_COORD_LIMIT, Math.min(CANVAS_COORD_LIMIT, n))
    : 0
