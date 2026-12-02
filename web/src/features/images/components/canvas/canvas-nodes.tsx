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
import { memo, useMemo } from 'react'
import { useTranslation } from 'react-i18next'

import { nodeTitle } from '../../lib/canvas-view'
import { offCanvasSources } from '../../lib/image-canvases'
import type { CanvasGraph, Point } from '../../lib/image-graph'
import { CanvasNode, type CanvasNodeProps } from './canvas-node'
import { GhostNode, type GhostActions } from './ghost-node'
import { linkFailureText } from './link-copy'
import type {
  CanvasLinkHandlers,
  LinkState,
  PortSide,
  SourceItem,
} from './link-types'

const NO_SOURCES: readonly SourceItem[] = []
const NO_IDS: readonly string[] = []

export type CanvasNodesProps = {
  graph: CanvasGraph
  /** Effective positions of the visible nodes (hidden nodes have none). */
  positions: ReadonlyMap<string, Point>
  hosts: readonly string[]
  canEdit: boolean
  /** Ports, Link buttons and the sources menu (signed-in canvas). */
  canLink: boolean
  /** Refs of the images on the canvas (a linked image outside it is "not on this canvas"). */
  memberIds: ReadonlySet<string>
  onRemove: CanvasNodeProps['onRemove']
  onAddSources: CanvasNodeProps['onAddSources']
  /** Keys on the hovered / focused node's lineage (it and every ancestor). */
  highlighted: ReadonlySet<string>
  draggingKey: string | null
  /** Role of every image node while a link is being made (empty when none is). */
  linkRoles: ReadonlyMap<string, LinkState>
  /** The side of the link being made. */
  linkSide: PortSide
  linkHandlers: CanvasLinkHandlers
  /** Cancel / retry / dismiss of the request (ghost) nodes. */
  jobActions: GhostActions
} & Pick<
  CanvasNodeProps,
  | 'getScale'
  | 'onOpen'
  | 'onEdit'
  | 'onHover'
  | 'onFocusNode'
  | 'onDragStart'
  | 'onDrag'
  | 'onDragEnd'
  | 'onMoveBy'
>

/**
 * Every visible node in DOM order (group by group, depth-first, so Tab follows the links).
 * Memoised: panning and zooming change only the world's transform and never re-render the nodes.
 */
export const CanvasNodes = memo(function CanvasNodes(props: CanvasNodesProps) {
  const { t } = useTranslation()
  const { graph, positions, highlighted, linkRoles } = props
  const uploaded = t('Uploaded image')
  const untitled = t('Untitled image')

  // The images each node is linked from, stable per graph so a node keeps still on every render.
  const sourceLists = useMemo(() => {
    const out = new Map<string, readonly SourceItem[]>()
    for (const node of graph.nodes) {
      const items: SourceItem[] = []
      for (const key of node.parentKeys) {
        const parent = graph.byKey.get(key)
        if (parent?.type !== 'image') continue
        items.push({
          key,
          title: nodeTitle(
            parent.image,
            parent.image.kind === 'upload' ? uploaded : untitled
          ),
        })
      }
      out.set(node.key, items.length > 0 ? items : NO_SOURCES)
    }
    return out
  }, [graph, uploaded, untitled])

  // Linked images that are not on this canvas, per node (stable arrays so nodes keep still).
  const offCanvas = useMemo(() => {
    const out = new Map<string, readonly string[]>()
    for (const node of graph.nodes) {
      if (node.type !== 'image') continue
      const ids = offCanvasSources(node.image, props.memberIds)
      if (ids.length > 0) out.set(node.key, ids)
    }
    return out
  }, [graph, props.memberIds])
  const linking = linkRoles.size > 0

  return (
    <>
      {graph.nodes.map((node) => {
        const pos = positions.get(node.key)
        if (!pos) return null
        if (node.type === 'ghost') {
          return (
            <GhostNode
              key={node.key}
              node={node}
              x={pos.x}
              y={pos.y}
              actions={props.jobActions}
              dimmed={linking}
            />
          )
        }
        const state = linkRoles.get(node.key)
        return (
          <CanvasNode
            key={node.key}
            node={node}
            sources={sourceLists.get(node.key) ?? NO_SOURCES}
            canLink={props.canLink}
            offCanvasIds={offCanvas.get(node.key) ?? NO_IDS}
            onRemove={props.onRemove}
            onAddSources={props.onAddSources}
            linkRole={state?.role ?? 'idle'}
            linkReason={state?.error ? linkFailureText(t, state.error) : null}
            linkSide={props.linkSide}
            linkHandlers={props.linkHandlers}
            x={pos.x}
            y={pos.y}
            hosts={props.hosts}
            canEdit={props.canEdit}
            highlighted={highlighted.has(node.key)}
            dragging={props.draggingKey === node.key}
            getScale={props.getScale}
            onOpen={props.onOpen}
            onEdit={props.onEdit}
            onHover={props.onHover}
            onFocusNode={props.onFocusNode}
            onDragStart={props.onDragStart}
            onDrag={props.onDrag}
            onDragEnd={props.onDragEnd}
            onMoveBy={props.onMoveBy}
          />
        )
      })}
    </>
  )
})
