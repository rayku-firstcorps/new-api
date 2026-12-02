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
import { Link2, X } from 'lucide-react'
import {
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
  type CSSProperties,
  type KeyboardEvent,
  type PointerEvent,
  type ReactNode,
} from 'react'
import { useTranslation } from 'react-i18next'

import { ConfirmDialog } from '@/components/confirm-dialog'
import { Button } from '@/components/ui/button'
import { cn } from '@/lib/utils'

import { CANVAS_VIEWPORT_ID } from '../../constants'
import type { CanvasImages } from '../../hooks/use-canvas-images'
import { useCanvasViewport } from '../../hooks/use-canvas-viewport'
import { nodeTitle } from '../../lib/canvas-view'
import {
  NODE_H,
  NODE_W,
  autoLayout,
  boundsOf,
  edgeGeometry,
  effectivePositions,
  inPoint,
  lineageOf,
  outPoint,
  pathBetween,
  screenToWorld,
  type CanvasGraph,
  type CanvasPositions,
  type Point,
} from '../../lib/image-graph'
import type { GeneratedImage } from '../../types'
import { CanvasControls } from './canvas-controls'
import { CanvasNodes } from './canvas-nodes'
import { CanvasEmpty, CanvasError, CanvasSkeleton } from './canvas-states'
import { CanvasWireActions, CanvasWires, PendingWire } from './canvas-wires'
import type { GhostActions } from './ghost-node'
import { useCanvasLinking } from './use-canvas-linking'

const GRID = 24
const HELP_ID = 'image-canvas-help'
const NO_MEMBERS: ReadonlySet<string> = new Set()

export type CanvasPanelProps = {
  /** Loading / error of the canvas and its images; `ready` draws the graph. */
  status: 'loading' | 'ready' | 'error'
  onRetry: () => void
  /** The forest of the member images plus the pending jobs (`buildCanvasGraph`). */
  graph: CanvasGraph
  /** The member images (with their link sources), for the link checks. */
  images: readonly GeneratedImage[]
  link: CanvasImages['link']
  unlink: CanvasImages['unlink']
  /** Positions the user chose (saved plus unsaved), and how to change them. */
  positions: CanvasPositions
  onMove: (id: string, x: number, y: number) => void
  onTidy: () => void
  /** `ImageStudioConfig.showcaseHosts`. */
  hosts: readonly string[]
  /** The selected model can edit images; without it the nodes have no Edit button. */
  canEdit: boolean
  /** Signed-out visitors (and a session still resolving): no ports, Link buttons, Unlink or menus. */
  readOnly: boolean
  /** Changes when a different canvas is shown: the view follows the automatic fit again. */
  canvasKey: string | null
  /** Refs of the images on this canvas. */
  memberIds?: ReadonlySet<string>
  /** Members whose image could not be loaded (deleted or not visible). */
  missingCount: number
  onOpen: (id: string) => void
  onEdit: (image: GeneratedImage) => void
  onRemove: (image: GeneratedImage) => void
  onAddSources: (ids: readonly string[]) => void
  /** Cancel / retry / dismiss of the request nodes. */
  jobActions: GhostActions
  /** The canvas name bar (name, History, New canvas); shown above everything else. */
  bar?: ReactNode
  /** Extra classes of the panel box (the page controls its height). */
  className?: string
  /** Extra classes of the compact empty state's box. */
  emptyClassName?: string
}

/**
 * The canvas, the user's workspace: a node graph of their images (plus the showcase image they
 * started from), wired from each source image to the images made from it, left to right, ending in
 * the final outputs. With nothing on it the panel is a short "what to do" card instead of the full
 * working height; a running request (ghost node) makes it grow at once. Nodes are draggable (the
 * positions are saved on the server), the background pans, the wheel and the controls zoom. One
 * transformed "world" holds an SVG layer of wires under the absolutely positioned HTML nodes. No
 * graph, canvas or drag library.
 */
export function CanvasPanel(props: CanvasPanelProps) {
  const { t } = useTranslation()
  const { graph, positions: saved, onMove, onTidy: onTidyMoves } = props
  const [element, setElement] = useState<HTMLDivElement | null>(null)
  const [linkedOnly, setLinkedOnly] = useState(false)
  const [tidyOpen, setTidyOpen] = useState(false)
  const [drag, setDrag] = useState<{
    key: string
    x: number
    y: number
  } | null>(null)
  const [hoverKey, setHoverKey] = useState<string | null>(null)
  const [focusKey, setFocusKey] = useState<string | null>(null)
  const [live, setLive] = useState('')
  const [hoverEdge, setHoverEdge] = useState<string | null>(null)
  const [focusEdge, setFocusEdge] = useState<string | null>(null)
  const [pinnedEdge, setPinnedEdge] = useState<string | null>(null)

  const auto = useMemo(
    () => autoLayout(graph, { includeStandalone: !linkedOnly }),
    [graph, linkedOnly]
  )
  const base = useMemo(() => effectivePositions(auto, saved), [auto, saved])
  const bounds = useMemo(() => boundsOf(base), [base])

  const viewport = useCanvasViewport({ element, bounds })
  const { zoomIn, zoomOut, resetZoom, fit, reveal, freeze, follow } = viewport
  const { x, y, k } = viewport.viewport

  const scaleRef = useRef(k)
  const baseRef = useRef(base)
  const viewRef = useRef({ x, y, k })
  const elementRef = useRef<HTMLDivElement | null>(null)
  useEffect(() => {
    scaleRef.current = k
    baseRef.current = base
    viewRef.current = { x, y, k }
    elementRef.current = element
  }, [k, base, x, y, element])
  const getScale = useCallback(() => scaleRef.current, [])
  const toWorld = useCallback((clientX: number, clientY: number): Point => {
    const el = elementRef.current
    if (!el) return { x: 0, y: 0 }
    const r = el.getBoundingClientRect()
    return screenToWorld(viewRef.current, {
      x: clientX - r.left,
      y: clientY - r.top,
    })
  }, [])
  const focusNode = useCallback((key: string) => {
    elementRef.current
      ?.querySelector<HTMLElement>(
        `[data-canvas-node="${key}"] [data-image-id]`
      )
      ?.focus({ preventScroll: true })
  }, [])

  // A different canvas starts with the automatic fit again.
  const [seenCanvas, setSeenCanvas] = useState(props.canvasKey)
  if (seenCanvas !== props.canvasKey) {
    setSeenCanvas(props.canvasKey)
    follow()
  }

  const { status } = props
  const canLink = !props.readOnly && status === 'ready'
  const linking = useCanvasLinking({
    images: props.images,
    link: props.link,
    unlink: props.unlink,
    graph,
    enabled: canLink,
    toWorld,
    announce: setLive,
    focusNode,
  })
  const { pending, roles, handlers: linkHandlers } = linking

  const view = useMemo(() => {
    if (!drag) return base
    const next = new Map(base)
    next.set(drag.key, { x: drag.x, y: drag.y })
    return next
  }, [base, drag])

  const edges = useMemo(() => edgeGeometry(graph, view), [graph, view])

  // Hovering or focusing a node highlights everything it derives from: every ancestor and wire.
  const activeKey = hoverKey ?? focusKey
  const { nodes: nodeSet, edges: edgeSet } = useMemo(
    () => lineageOf(graph, activeKey),
    [graph, activeKey]
  )
  const uploaded = t('Uploaded image')
  const untitled = t('Untitled image')
  const titles = useMemo(() => {
    const out = new Map<string, string>()
    for (const n of graph.nodes) {
      if (n.type !== 'image') continue
      out.set(
        n.key,
        nodeTitle(n.image, n.image.kind === 'upload' ? uploaded : untitled)
      )
    }
    return out
  }, [graph, uploaded, untitled])

  const shownEdge = hoverEdge ?? focusEdge ?? pinnedEdge
  const pinEdge = useCallback(
    (id: string) => setPinnedEdge((p) => (p === id ? null : id)),
    []
  )
  const unlinkWire = useCallback(
    (fromKey: string, toKey: string) => {
      setPinnedEdge(null)
      setHoverEdge(null)
      linkHandlers.unlink(fromKey, toKey)
    },
    [linkHandlers]
  )

  const pendingPath = useMemo(() => {
    if (!pending || pending.via !== 'drag') return null
    const p = view.get(pending.anchor)
    if (!p) return null
    const pointer = { x: pending.x, y: pending.y }
    return pending.side === 'out'
      ? pathBetween(outPoint(p), pointer)
      : pathBetween(pointer, inPoint(p))
  }, [pending, view])

  // ---------------------------------------------------------------------------- node handlers

  const onDragStart = useCallback(
    (key: string) => {
      freeze()
      const p = baseRef.current.get(key)
      if (p) setDrag({ key, x: p.x, y: p.y })
    },
    [freeze]
  )
  const onDrag = useCallback((key: string, nx: number, ny: number) => {
    setDrag({ key, x: nx, y: ny })
  }, [])
  const onDragEnd = useCallback(
    (key: string, nx: number, ny: number) => {
      onMove(key, nx, ny)
      setDrag(null)
    },
    [onMove]
  )
  const titleOfKey = linking.titleOf
  const onMoveBy = useCallback(
    (key: string, dx: number, dy: number) => {
      const p = baseRef.current.get(key)
      if (!p) return
      onMove(key, p.x + dx, p.y + dy)
      reveal({ x: p.x + dx, y: p.y + dy, width: NODE_W, height: NODE_H })
      setLive(t('Moved {{title}}', { title: titleOfKey(key) }))
    },
    [onMove, reveal, titleOfKey, t]
  )
  const onFocusNode = useCallback(
    (key: string | null, keyboard: boolean) => {
      setFocusKey(key)
      if (key === null || !keyboard) return
      const p = baseRef.current.get(key)
      if (p) reveal({ x: p.x, y: p.y, width: NODE_W, height: NODE_H })
    },
    [reveal]
  )

  // ------------------------------------------------------------------------------- controls

  const onLinkedOnly = useCallback(
    (value: boolean) => {
      setLinkedOnly(value)
      fit(
        boundsOf(
          effectivePositions(
            autoLayout(graph, { includeStandalone: !value }),
            saved
          )
        )
      )
    },
    [fit, graph, saved]
  )

  const movedCount = Object.keys(saved).length
  const onTidy = useCallback(() => {
    if (movedCount > 0) setTidyOpen(true)
    else fit(boundsOf(autoLayout(graph, { includeStandalone: !linkedOnly })))
  }, [movedCount, fit, graph, linkedOnly])
  const confirmTidy = useCallback(() => {
    onTidyMoves()
    setTidyOpen(false)
    fit(boundsOf(autoLayout(graph, { includeStandalone: !linkedOnly })))
  }, [onTidyMoves, fit, graph, linkedOnly])

  // ----------------------------------------------------------------------------------- render

  const dot = Math.max(GRID * k * (k < 0.5 ? 2 : 1), 8)
  const hasContent = graph.nodes.length > 0
  const showHint =
    status === 'ready' && graph.imageCount > 0 && graph.groupCount === 0

  const bindings = viewport.bindings
  const onViewportPointerDown = (e: PointerEvent<HTMLElement>) => {
    const outside = !(e.target as Element).closest('[data-wire]')
    if (pinnedEdge !== null && outside) setPinnedEdge(null)
    bindings.onPointerDown(e)
  }
  const onViewportKeyDown = (e: KeyboardEvent<HTMLElement>) => {
    if (e.key === 'Escape' && pinnedEdge !== null) setPinnedEdge(null)
    bindings.onKeyDown(e)
  }

  let body = null
  if (status === 'loading') body = <CanvasSkeleton />
  else if (status === 'error') body = <CanvasError onRetry={props.onRetry} />
  else if (hasContent) {
    body = (
      <div
        ref={setElement}
        id={CANVAS_VIEWPORT_ID}
        role='region'
        tabIndex={0}
        aria-label={t('Image canvas')}
        aria-describedby={HELP_ID}
        onPointerDown={onViewportPointerDown}
        onPointerMove={bindings.onPointerMove}
        onPointerUp={bindings.onPointerUp}
        onPointerCancel={bindings.onPointerCancel}
        onKeyDown={onViewportKeyDown}
        onScroll={(e) => {
          // Focus can scroll an `overflow: hidden` box; the view moves through the transform only.
          e.currentTarget.scrollTo(0, 0)
        }}
        style={{
          backgroundImage:
            'radial-gradient(circle, color-mix(in srgb, var(--foreground) 16%, transparent) 1px, transparent 1.3px)',
          backgroundSize: `${dot}px ${dot}px`,
          backgroundPosition: `${x}px ${y}px`,
        }}
        className={cn(
          'bg-background/40 focus-visible:ring-ring/60 relative min-h-0 flex-1 touch-none overflow-hidden rounded-b-xl select-none focus-visible:ring-2 focus-visible:outline-none focus-visible:ring-inset',
          viewport.interacting ? 'cursor-grabbing' : 'cursor-grab'
        )}
      >
        <div
          style={
            {
              transform: `translate(${x}px, ${y}px) scale(${k})`,
              transformOrigin: '0 0',
              willChange:
                viewport.interacting || drag !== null ? 'transform' : undefined,
              '--canvas-k': k,
            } as CSSProperties
          }
          className='absolute top-0 left-0'
        >
          <CanvasWires
            edges={edges}
            active={edgeSet}
            shown={shownEdge}
            editable={canLink}
            onHoverEdge={setHoverEdge}
            onPinEdge={pinEdge}
          />
          <CanvasNodes
            graph={graph}
            positions={view}
            hosts={props.hosts}
            canEdit={props.canEdit}
            canLink={canLink}
            memberIds={props.memberIds ?? NO_MEMBERS}
            onRemove={props.onRemove}
            onAddSources={props.onAddSources}
            linkRoles={roles}
            linkSide={pending?.side ?? 'out'}
            linkHandlers={linkHandlers}
            highlighted={nodeSet}
            draggingKey={drag?.key ?? null}
            getScale={getScale}
            onOpen={props.onOpen}
            onEdit={props.onEdit}
            onHover={setHoverKey}
            onFocusNode={onFocusNode}
            onDragStart={onDragStart}
            onDrag={onDrag}
            onDragEnd={onDragEnd}
            onMoveBy={onMoveBy}
            jobActions={props.jobActions}
          />
          {canLink && (
            <CanvasWireActions
              edges={edges}
              titles={titles}
              shown={shownEdge}
              onHoverEdge={setHoverEdge}
              onFocusEdge={setFocusEdge}
              onUnlink={unlinkWire}
            />
          )}
          {pendingPath !== null && <PendingWire d={pendingPath} />}
        </div>
        {showHint && (
          <p className='bg-popover/90 text-muted-foreground pointer-events-none absolute top-3 left-1/2 max-w-[calc(100%-24px)] -translate-x-1/2 rounded-full border px-3 py-1 text-center text-xs backdrop-blur'>
            {t('Link two images, or press Edit on one, to start a group.')}
          </p>
        )}
        <p id={HELP_ID} className='sr-only'>
          {t(
            'Every image is a node and wires lead from an image to the images linked from it, ending in the final outputs. An image can have several sources. Drag the background or use the arrow keys to pan, scroll or press plus and minus to zoom, press F to fit everything. Drag a node to move it, or focus it and press Alt with an arrow key. To link images, drag from the round handle on a node edge to another node, or focus a node and press L (or its Link button) and then choose the other image. To unlink, use the Unlink button on a wire or the sources menu of a node.'
          )}
        </p>
      </div>
    )
  }

  const header = (
    <div className='flex flex-wrap items-center justify-between gap-x-4 gap-y-2 border-b px-3 py-2'>
      <div className='flex min-w-0 flex-col text-sm'>
        {status === 'ready' && (
          <p className='tabular-nums'>
            {t('Images: {{images}} · Linked groups: {{groups}}', {
              images: graph.imageCount,
              groups: graph.groupCount,
            })}
          </p>
        )}
        <p className='text-muted-foreground hidden text-xs sm:block'>
          {t('Drag to move · scroll to zoom')}
        </p>
      </div>
      {status === 'ready' && hasContent && (
        <CanvasControls
          zoomPercent={Math.round(k * 100)}
          linkedOnly={linkedOnly}
          onLinkedOnly={onLinkedOnly}
          onZoomIn={zoomIn}
          onZoomOut={zoomOut}
          onResetZoom={resetZoom}
          onFit={() => fit()}
          onTidy={onTidy}
        />
      )}
    </div>
  )

  if (status === 'ready' && !hasContent) {
    return (
      <section
        aria-label={t('Canvas')}
        className={cn(
          'bg-card flex min-w-0 flex-col rounded-xl border',
          props.emptyClassName
        )}
      >
        {props.bar}
        <CanvasEmpty signedIn={!props.readOnly} />
      </section>
    )
  }

  return (
    <section
      aria-label={t('Canvas')}
      className={cn(
        'bg-card flex h-[62svh] min-h-[360px] min-w-0 flex-col rounded-xl border',
        props.className
      )}
    >
      {props.bar}
      {header}
      {props.missingCount > 0 && status === 'ready' && (
        <p className='text-muted-foreground border-b px-3 py-1.5 text-xs'>
          {t(
            'Some images on this canvas are no longer available ({{count}}).',
            {
              count: props.missingCount,
            }
          )}
        </p>
      )}
      {pending?.via === 'click' && (
        <div className='bg-primary/10 flex items-center justify-between gap-3 border-b px-3 py-2 text-sm'>
          <p className='flex min-w-0 items-center gap-2'>
            <Link2
              aria-hidden='true'
              className='text-primary size-4 shrink-0'
            />
            <span className='shrink-0 font-medium'>
              {pending.side === 'out'
                ? t('Choose the image this one leads to')
                : t('Choose the image that leads to this one')}
            </span>
            <span className='text-muted-foreground min-w-0 truncate'>
              {linking.titleOf(pending.anchor)}
            </span>
          </p>
          <Button
            type='button'
            variant='outline'
            size='sm'
            onClick={linking.cancel}
          >
            <X aria-hidden='true' />
            {t('Cancel')}
            <span aria-hidden='true' className='text-muted-foreground'>
              Esc
            </span>
          </Button>
        </div>
      )}
      {body}
      <p role='status' className='sr-only'>
        {live}
      </p>
      <ConfirmDialog
        open={tidyOpen}
        onOpenChange={setTidyOpen}
        title={t('Tidy up the canvas?')}
        desc={t(
          'The nodes you moved will go back to their automatic place. Moved nodes: {{count}}.',
          { count: movedCount }
        )}
        confirmText={t('Tidy up')}
        cancelBtnText={t('Keep my layout')}
        handleConfirm={confirmTidy}
      />
    </section>
  )
}
