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
import { Unlink } from 'lucide-react'
import { memo } from 'react'
import { useTranslation } from 'react-i18next'

import { cn } from '@/lib/utils'

import { GHOST_PREFIX, type EdgeGeometry } from '../../lib/image-graph'

const WirePath = memo(function WirePath(props: {
  d: string
  to: { x: number; y: number }
  dashed: boolean
  active: boolean
}) {
  return (
    <>
      <path
        d={props.d}
        fill='none'
        strokeWidth={props.active ? 3 : 2}
        strokeDasharray={props.dashed ? '6 6' : undefined}
        strokeLinecap='round'
        className={cn(
          '[vector-effect:non-scaling-stroke]',
          props.active ? 'stroke-primary' : 'stroke-muted-foreground/60'
        )}
      />
      <circle
        cx={props.to.x}
        cy={props.to.y}
        r={props.active ? 4.5 : 3.5}
        className={props.active ? 'fill-primary' : 'fill-muted-foreground/60'}
      />
    </>
  )
})

/** The invisible, generous stroke that makes a wire hoverable and tappable. */
const WireHit = memo(function WireHit(props: {
  id: string
  d: string
  onHover: (id: string | null) => void
  onPin: (id: string) => void
}) {
  return (
    <path
      d={props.d}
      fill='none'
      stroke='transparent'
      strokeWidth={18}
      data-wire={props.id}
      data-canvas-interactive=''
      onPointerEnter={() => props.onHover(props.id)}
      onPointerLeave={() => props.onHover(null)}
      onClick={() => props.onPin(props.id)}
      style={{ pointerEvents: 'stroke', cursor: 'pointer' }}
      className='[vector-effect:non-scaling-stroke]'
    />
  )
})

export type CanvasWiresProps = {
  edges: readonly EdgeGeometry[]
  /** Ids of the wires on the hovered / focused node's lineage. */
  active: ReadonlySet<string>
  /** The wire being hovered, focused or tapped (highlighted, its Unlink button shown). */
  shown: string | null
  /** Wires can be unlinked (signed-in canvas). */
  editable: boolean
  onHoverEdge: (id: string | null) => void
  onPinEdge: (id: string) => void
}

/**
 * The wires, drawn under the nodes in the world's coordinates, each with an invisible wide hit
 * stroke. Wires on the lineage of the hovered or focused node (every ancestor) are drawn again in
 * the accent colour and thicker. The wires' own Unlink buttons are in `CanvasWireActions`.
 */
export const CanvasWires = memo(function CanvasWires(props: CanvasWiresProps) {
  const { edges, active, shown } = props
  return (
    <svg
      aria-hidden='true'
      focusable='false'
      width='1'
      height='1'
      className='pointer-events-none absolute top-0 left-0 overflow-visible'
    >
      <g>
        {edges.map((e) => (
          <WirePath
            key={e.id}
            d={e.d}
            to={e.to}
            dashed={e.toKey.startsWith(GHOST_PREFIX)}
            active={e.id === shown}
          />
        ))}
      </g>
      {active.size > 0 && (
        <g>
          {edges
            .filter((e) => active.has(e.id) && e.id !== shown)
            .map((e) => (
              <WirePath
                key={e.id}
                d={e.d}
                to={e.to}
                dashed={e.toKey.startsWith(GHOST_PREFIX)}
                active
              />
            ))}
        </g>
      )}
      {props.editable && (
        <g>
          {edges
            .filter((e) => !e.toKey.startsWith(GHOST_PREFIX))
            .map((e) => (
              <WireHit
                key={e.id}
                id={e.id}
                d={e.d}
                onHover={props.onHoverEdge}
                onPin={props.onPinEdge}
              />
            ))}
        </g>
      )}
    </svg>
  )
})

/** The wire being dragged from a port to the pointer. */
export const PendingWire = memo(function PendingWire(props: { d: string }) {
  return (
    <svg
      aria-hidden='true'
      focusable='false'
      width='1'
      height='1'
      className='pointer-events-none absolute top-0 left-0 z-30 overflow-visible'
    >
      <path
        d={props.d}
        fill='none'
        strokeWidth={3}
        strokeDasharray='7 6'
        strokeLinecap='round'
        className='stroke-primary [vector-effect:non-scaling-stroke]'
      />
    </svg>
  )
})

const WireButton = memo(function WireButton(props: {
  edge: EdgeGeometry
  label: string
  shown: boolean
  onHover: (id: string | null) => void
  onFocusEdge: (id: string | null) => void
  onUnlink: (fromKey: string, toKey: string) => void
}) {
  const { t } = useTranslation()
  const { edge } = props
  return (
    <button
      type='button'
      data-wire={edge.id}
      data-canvas-interactive=''
      aria-label={props.label}
      onClick={() => props.onUnlink(edge.fromKey, edge.toKey)}
      onPointerEnter={() => props.onHover(edge.id)}
      onPointerLeave={() => props.onHover(null)}
      onFocus={() => props.onFocusEdge(edge.id)}
      onBlur={() => props.onFocusEdge(null)}
      style={{ left: edge.mid.x, top: edge.mid.y }}
      className={cn(
        'bg-popover text-popover-foreground hover:border-primary hover:text-primary focus-visible:ring-ring/50 absolute z-20 inline-flex h-6 min-w-6 [transform:translate(-50%,-50%)_scale(calc(1/var(--canvas-k,1)))] items-center gap-1 rounded-full border px-1.5 text-[11px] font-medium outline-none focus-visible:ring-3 motion-safe:transition-opacity motion-safe:duration-100',
        props.shown
          ? 'opacity-100'
          : 'pointer-events-none opacity-0 focus-visible:opacity-100'
      )}
    >
      <Unlink aria-hidden='true' className='size-3' />
      {t('Unlink')}
    </button>
  )
})

export type CanvasWireActionsProps = {
  edges: readonly EdgeGeometry[]
  /** Short prompt snippet of every node, for the buttons' names. */
  titles: ReadonlyMap<string, string>
  shown: string | null
  onHoverEdge: (id: string | null) => void
  onFocusEdge: (id: string | null) => void
  onUnlink: (fromKey: string, toKey: string) => void
}

/**
 * One small "Unlink" button per wire, at its midpoint, in the world layer. Hidden until the wire
 * is hovered, tapped or the button is focused (Tab reaches every one; the focused one shows). Kept
 * at a constant on-screen size with the `--canvas-k` variable the panel sets on the world.
 */
export const CanvasWireActions = memo(function CanvasWireActions(
  props: CanvasWireActionsProps
) {
  const { t } = useTranslation()
  return (
    <>
      {props.edges
        .filter((e) => !e.toKey.startsWith(GHOST_PREFIX))
        .map((e) => (
          <WireButton
            key={e.id}
            edge={e}
            label={t('Unlink {{from}} to {{to}}', {
              from: props.titles.get(e.fromKey) ?? '',
              to: props.titles.get(e.toKey) ?? '',
            })}
            shown={e.id === props.shown}
            onHover={props.onHoverEdge}
            onFocusEdge={props.onFocusEdge}
            onUnlink={props.onUnlink}
          />
        ))}
    </>
  )
})
