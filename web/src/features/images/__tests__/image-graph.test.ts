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
import { describe, expect, it } from 'vitest'

import {
  GROUP_GAP,
  MAX_ZOOM,
  MIN_ZOOM,
  NODE_H,
  NODE_W,
  PITCH_X,
  PITCH_Y,
  STANDALONE_COLUMNS,
  autoLayout,
  boundsOf,
  buildCanvasGraph,
  clampZoom,
  edgeGeometry,
  edgePath,
  lineageOf,
  pathBetween,
  wireMid,
  effectivePositions,
  fitToBounds,
  ghostKey,
  orderedImages,
  panBy,
  screenToWorld,
  worldToScreen,
  zoomAt,
  type Point,
} from '../lib/image-graph'
import type { GeneratedImage, ImageJob } from '../types'
import { must } from './test-utils'

const id = (n: number): string => `img_${String(n).padStart(20, '0')}`

type Src = string | number | readonly (string | number)[] | null

function img(n: number, source: Src = null, minute = n): GeneratedImage {
  let list: readonly (string | number)[] = []
  if (source !== null) list = typeof source === 'object' ? source : [source]
  const sourceImageIds = list.map((x) => (typeof x === 'number' ? id(x) : x))
  return {
    id: id(n),
    jobId: `job_${String(n).padStart(20, '0')}`,
    createdAt: new Date(Date.UTC(2026, 0, 1, 0, minute)).toISOString(),
    model: 'm',
    prompt: `prompt ${n}`,
    kind: sourceImageIds.length === 0 ? 'generate' : 'edit',
    sourceImageIds,
    size: '1024x1024',
    quality: 'standard',
    width: 1024,
    height: 1024,
    format: 'png',
    thumbUrl: '/api/images/thumb',
    url: '/api/images/file',
    bytes: null,
    favorite: false,
    sample: false,
    quota: null,
    requestId: null,
  }
}

function job(
  n: number,
  status: ImageJob['status'],
  source: string | null
): ImageJob {
  return {
    id: `job_${String(n).padStart(20, 'a')}`,
    createdAt: new Date(Date.UTC(2026, 0, 2, 0, n)).toISOString(),
    kind: source === null ? 'generate' : 'edit',
    status,
    failureReason: null,
    prompt: 'p',
    model: 'm',
    size: '1024x1024',
    quality: 'standard',
    count: 1,
    sourceRef: source,
    canvasId: null,
    requestId: null,
    quota: null,
    resultRefs: [],
    startedAt: null,
    finishedAt: null,
  }
}

describe('buildCanvasGraph', () => {
  it('builds a chain with root, depth, ancestors and one final output', () => {
    const g = buildCanvasGraph([img(1), img(2, 1), img(3, 2)])
    const [a, b, c] = [id(1), id(2), id(3)].map((k) => must(g.byKey.get(k)))
    expect(a.isRoot).toBe(true)
    expect(a.isFinal).toBe(false)
    expect(b.depth).toBe(1)
    expect(c.depth).toBe(2)
    expect([...c.ancestors]).toEqual(expect.arrayContaining([id(1), id(2)]))
    expect(c.ancestors.size).toBe(2)
    expect(c.groupId).toBe(id(1))
    expect(c.isFinal).toBe(true)
    expect(b.isFinal).toBe(false)
    expect(a.descendants).toBe(2)
    expect(g.groupCount).toBe(1)
    expect(g.edges.map((e) => e.id)).toEqual([
      `${id(1)}>${id(2)}`,
      `${id(2)}>${id(3)}`,
    ])
  })

  it('branches, ordering children by createdAt then id', () => {
    const g = buildCanvasGraph([
      img(1),
      img(4, 1, 5),
      img(2, 1, 9),
      img(3, 1, 9),
    ])
    expect(must(g.byKey.get(id(1))).childKeys).toEqual([id(4), id(2), id(3)])
    expect(g.nodes.filter((n) => n.isFinal)).toHaveLength(3)
  })

  it('keeps edits of one job sharing a parent as siblings', () => {
    const a = img(2, 1)
    const b = { ...img(3, 1), jobId: a.jobId, jobIndex: 1, jobCount: 2 }
    const g = buildCanvasGraph([img(1), a, b])
    expect(must(g.byKey.get(id(1))).childKeys).toHaveLength(2)
  })

  it('flags an orphan root when the source is not loaded', () => {
    const g = buildCanvasGraph([img(2, 'img_missing0000000000'), img(3, 2)])
    expect(g.edges).toHaveLength(1)
    const o = must(g.byKey.get(id(2)))
    expect(o.orphan).toBe(true)
    expect(o.isRoot).toBe(true)
    expect(o.isFinal).toBe(false)
    expect(must(g.byKey.get(id(3))).isFinal).toBe(true)
  })

  it('treats self references and cycles as missing links', () => {
    const self = buildCanvasGraph([img(1, 1)])
    expect(must(self.byKey.get(id(1))).orphan).toBe(true)
    expect(must(self.byKey.get(id(1))).parentKeys).toEqual([])

    const g = buildCanvasGraph([img(1, 3), img(2, 1), img(3, 2)])
    expect(g.nodes).toHaveLength(3)
    const roots = g.nodes.filter((n) => n.isRoot)
    expect(roots).toHaveLength(1)
    expect(must(roots[0]).orphan).toBe(true)
    const keys = new Set(g.nodes.map((n) => n.key))
    expect(keys.size).toBe(3)
    // No node is its own ancestor.
    for (const n of g.nodes) expect(n.ancestors.has(n.key)).toBe(false)
    for (const e of g.edges) {
      expect(must(g.byKey.get(e.toKey)).depth).toBeGreaterThan(
        must(g.byKey.get(e.fromKey)).depth
      )
    }
  })

  it('marks standalone images and counts only linked groups', () => {
    const g = buildCanvasGraph([img(1), img(2), img(3), img(4, 3)])
    expect(must(g.byKey.get(id(1))).standalone).toBe(true)
    expect(must(g.byKey.get(id(3))).standalone).toBe(false)
    expect(g.groupCount).toBe(1)
    expect(g.imageCount).toBe(4)
    // Groups first, then the singles newest first.
    expect(g.nodes.map((n) => n.key)).toEqual([id(3), id(4), id(2), id(1)])
  })

  it('orders groups by their newest activity', () => {
    const g = buildCanvasGraph([
      img(1, null, 1),
      img(2, 1, 2),
      img(3, null, 3),
      img(4, 3, 4),
      img(5, 1, 10),
    ])
    expect(g.groups.map((t) => t.id)).toEqual([id(1), id(3)])
  })

  it('ignores duplicate ids', () => {
    expect(buildCanvasGraph([img(1), img(1)]).nodes).toHaveLength(1)
  })

  it('adds ghost nodes for pending jobs, hung off their source', () => {
    const g = buildCanvasGraph(
      [img(1), img(2)],
      [
        job(1, 'running', id(1)),
        job(2, 'queued', null),
        job(3, 'succeeded', id(1)),
        job(4, 'failed', 'img_unknown00000000000'),
        job(5, 'canceled', null),
      ]
    )
    const root = must(g.byKey.get(id(1)))
    expect(root.childKeys).toHaveLength(1)
    const ghost = must(g.byKey.get(must(root.childKeys[0])))
    expect(ghost.type).toBe('ghost')
    expect(ghost.isFinal).toBe(false)
    expect(root.isFinal).toBe(false)
    expect(root.standalone).toBe(false)
    const ghosts = g.nodes.filter((n) => n.type === 'ghost')
    expect(ghosts).toHaveLength(3)
    expect(g.imageCount).toBe(2)
    // Ghost roots lead the grid.
    const singles = g.nodes.slice(2)
    expect(must(singles[0]).type).toBe('ghost')
  })

  it('lists images group by group for the detail dialog', () => {
    const g = buildCanvasGraph([img(1), img(2, 1), img(3), img(4, 1)])
    expect(orderedImages(g).map((i) => i.id)).toEqual([
      id(1),
      id(2),
      id(4),
      id(3),
    ])
  })
})

describe('buildCanvasGraph: several sources (a network)', () => {
  // 1 -> 2, 1 -> 3, 2 -> 4, 3 -> 4 (diamond), 4 -> 5
  const diamond = [img(1), img(2, 1), img(3, 1), img(4, [2, 3]), img(5, 4)]

  it('gives a multi-parent node every wire, in sourceImageIds order', () => {
    const g = buildCanvasGraph(diamond)
    const n4 = must(g.byKey.get(id(4)))
    expect(n4.parentKeys).toEqual([id(2), id(3)])
    expect(must(g.byKey.get(id(2))).childKeys).toEqual([id(4)])
    expect(g.edges.map((e) => e.id)).toEqual(
      expect.arrayContaining([`${id(2)}>${id(4)}`, `${id(3)}>${id(4)}`])
    )
    expect(g.edges).toHaveLength(5)
    expect(g.groupCount).toBe(1)
    expect(new Set(g.nodes.map((n) => n.groupId))).toEqual(new Set([id(1)]))
  })

  it('takes the depth from the longest path, so every wire runs left to right', () => {
    // 1 -> 2 -> 3 and 1 -> 3: node 3 sits at depth 2, not 1.
    const g = buildCanvasGraph([img(1), img(2, 1), img(3, [1, 2])])
    expect(must(g.byKey.get(id(3))).depth).toBe(2)
    const d = buildCanvasGraph(diamond)
    for (const e of d.edges) {
      expect(must(d.byKey.get(e.toKey)).depth).toBeGreaterThan(
        must(d.byKey.get(e.fromKey)).depth
      )
    }
    expect(must(d.byKey.get(id(5))).depth).toBe(3)
  })

  it('knows roots, sinks (finals) and ancestors', () => {
    const g = buildCanvasGraph([...diamond, img(6)])
    const roots = g.nodes.filter((n) => n.isRoot).map((n) => n.key)
    expect(roots.sort()).toEqual([id(1), id(6)])
    expect(g.nodes.filter((n) => n.isFinal).map((n) => n.key)).toEqual([id(5)])
    expect(must(g.byKey.get(id(6))).isFinal).toBe(false)
    expect(must(g.byKey.get(id(6))).standalone).toBe(true)
    expect([...must(g.byKey.get(id(5))).ancestors].sort()).toEqual([
      id(1),
      id(2),
      id(3),
      id(4),
    ])
    expect([...must(g.byKey.get(id(4))).ancestors].sort()).toEqual([
      id(1),
      id(2),
      id(3),
    ])
    expect(must(g.byKey.get(id(1))).descendants).toBe(4)
    expect(must(g.byKey.get(id(4))).descendants).toBe(1)
  })

  it('joins two roots into one group and counts it once', () => {
    const g = buildCanvasGraph([img(1), img(2), img(3, [1, 2]), img(4)])
    expect(g.groupCount).toBe(1)
    expect(must(g.byKey.get(id(2))).groupId).toBe(id(1))
    expect(must(g.groups[0]).keys).toHaveLength(3)
    expect(new Set(must(g.groups[0]).keys).size).toBe(3)
  })

  it('flags an unavailable source without making it an edge, even next to a good one', () => {
    const g = buildCanvasGraph([img(1), img(2, [1, 'img_missing0000000000'])])
    const n = must(g.byKey.get(id(2)))
    expect(n.orphan).toBe(true)
    expect(n.parentKeys).toEqual([id(1)])
    expect(n.isRoot).toBe(false)
    expect(must(g.byKey.get(id(1))).orphan).toBe(false)
  })

  it('ignores duplicate sources and drops the edge that closes a cycle', () => {
    const dup = buildCanvasGraph([img(1), img(2, [1, 1])])
    expect(dup.edges).toHaveLength(1)
    const cyc = buildCanvasGraph([
      img(1, 3),
      img(2, 1),
      img(3, 2),
      img(4, [3, 4]),
    ])
    expect(cyc.nodes).toHaveLength(4)
    expect(cyc.edges).toHaveLength(3)
    for (const e of cyc.edges) {
      expect(must(cyc.byKey.get(e.toKey)).depth).toBeGreaterThan(
        must(cyc.byKey.get(e.fromKey)).depth
      )
    }
    for (const n of cyc.nodes) expect(n.ancestors.has(n.key)).toBe(false)
  })

  it('lists the lineage of a node: itself, every ancestor and the wires among them', () => {
    const g = buildCanvasGraph([...diamond, img(6, 3)])
    const l = lineageOf(g, id(4))
    expect([...l.nodes].sort()).toEqual([id(1), id(2), id(3), id(4)])
    expect([...l.edges].sort()).toEqual(
      [
        `${id(1)}>${id(2)}`,
        `${id(1)}>${id(3)}`,
        `${id(2)}>${id(4)}`,
        `${id(3)}>${id(4)}`,
      ].sort()
    )
    expect(lineageOf(g, id(1)).nodes.size).toBe(0)
    expect(lineageOf(g, null).edges.size).toBe(0)
  })

  it('hangs a pending edit job off its source as a ghost child', () => {
    const g = buildCanvasGraph(diamond, [job(1, 'running', id(4))])
    const n4 = must(g.byKey.get(id(4)))
    expect(n4.childKeys).toHaveLength(2)
    const ghost = must(
      g.byKey.get(must(n4.childKeys.find((k) => k.startsWith('job:'))))
    )
    expect(ghost.parentKeys).toEqual([id(4)])
    expect(ghost.isFinal).toBe(false)
  })
})

describe('autoLayout of a network', () => {
  const diamond = [img(1), img(2, 1), img(3, 1), img(4, [2, 3]), img(5, 4)]
  const noOverlap = (pos: Map<string, Point>) => {
    const list = [...pos.values()]
    for (let i = 0; i < list.length; i++) {
      for (let j = i + 1; j < list.length; j++) {
        const a = must(list[i])
        const b = must(list[j])
        expect(
          a.x < b.x + NODE_W &&
            b.x < a.x + NODE_W &&
            a.y < b.y + NODE_H &&
            b.y < a.y + NODE_H
        ).toBe(false)
      }
    }
  }

  it('puts every wire left to right and centres a child between its parents', () => {
    const g = buildCanvasGraph(diamond)
    const pos = autoLayout(g)
    for (const e of g.edges) {
      expect(must(pos.get(e.toKey)).x).toBeGreaterThan(
        must(pos.get(e.fromKey)).x
      )
    }
    expect(must(pos.get(id(4))).y).toBeCloseTo(
      (must(pos.get(id(2))).y + must(pos.get(id(3))).y) / 2
    )
    expect(must(pos.get(id(1))).y).toBeCloseTo(
      (must(pos.get(id(2))).y + must(pos.get(id(3))).y) / 2
    )
    noOverlap(pos)
  })

  it('does not overlap nodes in a dense network', () => {
    const imgs = [
      img(1),
      img(2),
      img(3),
      img(4, [1, 2]),
      img(5, [2, 3]),
      img(6, [1, 3]),
      img(7, [4, 5, 6]),
      img(8, [1, 7]),
      img(9, [6]),
      img(10, [8, 9]),
    ]
    const pos = autoLayout(buildCanvasGraph(imgs))
    expect(pos.size).toBe(10)
    noOverlap(pos)
  })

  it('orders a column to avoid crossings, deterministically', () => {
    // Two roots, each with one child, created so the naive order would cross the wires.
    const imgs = [
      img(1, null, 1),
      img(2, null, 2),
      img(3, [1], 4),
      img(4, [2], 3),
      img(5, [3, 4]),
    ]
    const g = buildCanvasGraph(imgs)
    const pos = autoLayout(g)
    const wires = g.edges.map((e) => [e.fromKey, e.toKey] as const)
    let crossings = 0
    for (let i = 0; i < wires.length; i++) {
      for (let j = i + 1; j < wires.length; j++) {
        const [a, b] = [must(wires[i]), must(wires[j])]
        const sameColumns =
          must(g.byKey.get(a[0])).depth === must(g.byKey.get(b[0])).depth &&
          must(g.byKey.get(a[1])).depth === must(g.byKey.get(b[1])).depth
        const crossed =
          (must(pos.get(a[0])).y - must(pos.get(b[0])).y) *
            (must(pos.get(a[1])).y - must(pos.get(b[1])).y) <
          0
        if (sameColumns && a[0] !== b[0] && a[1] !== b[1] && crossed) {
          crossings++
        }
      }
    }
    expect(crossings).toBe(0)
    expect([...autoLayout(buildCanvasGraph([...imgs].reverse()))]).toEqual([
      ...pos,
    ])
  })

  it('stacks two groups without overlap and keeps the newest on top', () => {
    const g = buildCanvasGraph([
      ...diamond,
      img(10, null, 50),
      img(11, [10], 51),
    ])
    const pos = autoLayout(g)
    noOverlap(pos)
    expect(must(pos.get(id(10))).y).toBe(0)
    expect(must(pos.get(id(1))).y).toBeGreaterThan(must(pos.get(id(11))).y)
  })
})

describe('wire geometry', () => {
  it('puts the midpoint on the curve, halfway for a symmetric wire', () => {
    expect(wireMid({ x: 0, y: 0 }, { x: 200, y: 100 })).toEqual({
      x: 100,
      y: 50,
    })
    expect(pathBetween({ x: 0, y: 0 }, { x: 200, y: 100 })).toMatch(/^M 0 0 C /)
  })
  it('exposes the midpoint on every edge', () => {
    const g = buildCanvasGraph([img(1), img(2, 1)])
    const [e] = edgeGeometry(g, autoLayout(g))
    expect(must(e).mid).toEqual(wireMid(must(e).from, must(e).to))
  })
})

describe('autoLayout', () => {
  const images = [
    img(1),
    img(2, 1),
    img(3, 1),
    img(4, 2),
    img(5, 2),
    img(6),
    img(7, 6),
    img(8),
    img(9),
    img(10),
    img(11),
    img(12),
    img(13),
  ]
  const g = buildCanvasGraph(images)

  it('is deterministic', () => {
    expect([...autoLayout(g)]).toEqual([
      ...autoLayout(buildCanvasGraph([...images].reverse())),
    ])
  })

  it('puts columns at depth and centres parents on their children', () => {
    const pos = autoLayout(g)
    const p = (n: number) => must(pos.get(id(n)))
    expect(p(1).x).toBe(0)
    expect(p(2).x).toBe(PITCH_X)
    expect(p(4).x).toBe(2 * PITCH_X)
    expect(p(4).y).toBe(p(5).y - PITCH_Y)
    expect(p(2).y).toBe((p(4).y + p(5).y) / 2)
    expect(p(1).y).toBe((p(2).y + p(3).y) / 2)
  })

  it('never overlaps two nodes', () => {
    const pos = autoLayout(g)
    const list = [...pos.values()]
    expect(list).toHaveLength(images.length)
    for (let i = 0; i < list.length; i++) {
      for (let j = i + 1; j < list.length; j++) {
        const a = must(list[i])
        const b = must(list[j])
        const overlap =
          a.x < b.x + NODE_W &&
          b.x < a.x + NODE_W &&
          a.y < b.y + NODE_H &&
          b.y < a.y + NODE_H
        expect(overlap).toBe(false)
      }
    }
  })

  it('stacks groups with a gap and packs standalone images in a grid', () => {
    const pos = autoLayout(g)
    const grid = [8, 9, 10, 11, 12, 13].map((n) => must(pos.get(id(n))))
    expect(new Set(grid.map((q) => q.x)).size).toBe(STANDALONE_COLUMNS)
    expect(Math.max(...grid.map((q) => q.y))).toBeGreaterThan(
      Math.min(...grid.map((q) => q.y))
    )
    // The tree with the newest activity (6 → 7) comes first; the next starts a gap below it.
    expect(must(pos.get(id(4))).y).toBe(
      must(pos.get(id(7))).y + NODE_H + GROUP_GAP
    )
  })

  it('puts the block with the newest activity on top', () => {
    const top = (pos: Map<string, { y: number }>, ns: number[]) =>
      Math.min(...ns.map((n) => must(pos.get(id(n))).y))
    const bottom = (pos: Map<string, { y: number }>, ns: number[]) =>
      Math.max(...ns.map((n) => must(pos.get(id(n))).y)) + NODE_H
    const treeIds = [1, 2, 3, 4, 5, 6, 7]
    const gridIds = [8, 9, 10, 11, 12, 13]

    // Here the standalone images (8–13) are newer than every tree: the grid leads from y = 0.
    const gridFirst = autoLayout(g)
    expect(top(gridFirst, gridIds)).toBe(0)
    expect(top(gridFirst, treeIds)).toBe(bottom(gridFirst, gridIds) + GROUP_GAP)

    // A new edit (14, made from 1) makes a tree the newest thing: trees lead.
    const edited = buildCanvasGraph([...images, img(14, 1)])
    const treesFirst = autoLayout(edited)
    expect(top(treesFirst, [...treeIds, 14])).toBe(0)
    expect(top(treesFirst, gridIds)).toBe(
      bottom(treesFirst, [...treeIds, 14]) + GROUP_GAP
    )

    // A running generation (a ghost root) is always the newest: the grid leads, ghost first.
    const withGhost = buildCanvasGraph(
      [...images, img(14, 1)],
      [job(1, 'running', null)]
    )
    const ghost = ghostKey(
      must(must(withGhost.nodes.find((n) => n.type === 'ghost')).job).id
    )
    expect(autoLayout(withGhost).get(ghost)).toEqual({ x: 0, y: 0 })
  })

  it('can leave standalone images out but keeps ghost roots', () => {
    const withGhost = buildCanvasGraph(images, [job(1, 'running', null)])
    const pos = autoLayout(withGhost, { includeStandalone: false })
    expect(pos.has(id(8))).toBe(false)
    expect(
      pos.has(
        ghostKey(
          must(must(withGhost.nodes.find((n) => n.type === 'ghost')).job).id
        )
      )
    ).toBe(true)
    expect(pos.has(id(2))).toBe(true)
  })

  it('handles an empty graph', () => {
    expect(autoLayout(buildCanvasGraph([])).size).toBe(0)
    expect(boundsOf(new Map())).toBeNull()
  })
})

describe('effective positions and wires', () => {
  const g = buildCanvasGraph([img(1), img(2, 1)])
  const auto = autoLayout(g)

  it('prefers the saved override', () => {
    const eff = effectivePositions(auto, { [id(2)]: [500, 40] })
    expect(eff.get(id(2))).toEqual({ x: 500, y: 40 })
    expect(eff.get(id(1))).toEqual(auto.get(id(1)))
  })

  it('ignores inherited keys', () => {
    const eff = effectivePositions(auto, {})
    expect(eff.get(id(1))).toEqual(auto.get(id(1)))
  })

  it('runs a wire from the right-centre of the parent to the left-centre of the child', () => {
    const [e] = edgeGeometry(g, auto)
    const p = must(auto.get(id(1)))
    const c = must(auto.get(id(2)))
    expect(must(e).from).toEqual({ x: p.x + NODE_W, y: p.y + NODE_H / 2 })
    expect(must(e).to).toEqual({ x: c.x, y: c.y + NODE_H / 2 })
    expect(
      must(e).d.startsWith(`M ${must(e).from.x} ${must(e).from.y} C `)
    ).toBe(true)
    expect(must(e).d.endsWith(`${must(e).to.x} ${must(e).to.y}`)).toBe(true)
  })

  it('follows a dragged node and skips hidden ones', () => {
    const moved = effectivePositions(auto, { [id(2)]: [10, 300] })
    expect(must(edgeGeometry(g, moved)[0]).to).toEqual({
      x: 10,
      y: 300 + NODE_H / 2,
    })
    const hidden = new Map(auto)
    hidden.delete(id(2))
    expect(edgeGeometry(g, hidden)).toEqual([])
    expect(edgePath({ x: 0, y: 0 }, { x: 0, y: 0 })).toMatch(/^M /)
  })
})

describe('viewport maths', () => {
  it('clamps zoom', () => {
    expect(clampZoom(0.01)).toBe(MIN_ZOOM)
    expect(clampZoom(50)).toBe(MAX_ZOOM)
    expect(clampZoom(Number.NaN)).toBe(1)
  })

  it('zooms around a point, keeping it fixed', () => {
    const vp = { x: 30, y: -10, k: 1 }
    const at: Point = { x: 200, y: 120 }
    const before = screenToWorld(vp, at)
    const next = zoomAt(vp, 1.6, at)
    expect(next.k).toBe(1.6)
    const after = screenToWorld(next, at)
    expect(after.x).toBeCloseTo(before.x)
    expect(after.y).toBeCloseTo(before.y)
    expect(zoomAt(vp, 99, at).k).toBe(MAX_ZOOM)
  })

  it('converts world and screen both ways', () => {
    const vp = { x: 10, y: 20, k: 0.5 }
    expect(screenToWorld(vp, worldToScreen(vp, { x: 123, y: -45 }))).toEqual({
      x: 123,
      y: -45,
    })
    expect(panBy(vp, 5, -5)).toEqual({ x: 15, y: 15, k: 0.5 })
  })

  it('fits bounds centred with padding and never zooms in beyond 100%', () => {
    const size = { width: 800, height: 400 }
    const big = fitToBounds({ x: 0, y: 0, width: 3000, height: 1000 }, size, 40)
    expect(big.k).toBeCloseTo(720 / 3000)
    const tl = worldToScreen(big, { x: 0, y: 0 })
    const br = worldToScreen(big, { x: 3000, y: 1000 })
    expect(tl.x).toBeCloseTo(40)
    expect(size.width - br.x).toBeCloseTo(40)
    expect(tl.y).toBeCloseTo(size.height - br.y)
    const small = fitToBounds({ x: 100, y: 100, width: 100, height: 50 }, size)
    expect(small.k).toBe(1)
    const c = worldToScreen(small, { x: 150, y: 125 })
    expect(c).toEqual({ x: 400, y: 200 })
    expect(fitToBounds(null, size).k).toBe(1)
    expect(fitToBounds({ x: 0, y: 0, width: 1e9, height: 1e9 }, size).k).toBe(
      MIN_ZOOM
    )
  })
})
