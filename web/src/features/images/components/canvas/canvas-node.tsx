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
import {
  Ellipsis,
  Flag,
  ImageMinus,
  ImagePlus,
  Link2,
  Pencil,
  Unlink,
} from 'lucide-react'
import { memo, useRef, type KeyboardEvent, type PointerEvent } from 'react'
import { useTranslation } from 'react-i18next'

import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuGroup,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu'
import { cn } from '@/lib/utils'

import { nodeKindOf, nodeTitle } from '../../lib/canvas-view'
import {
  NODE_H,
  NODE_MOVE_STEP,
  NODE_W,
  type ImageGraphNode,
} from '../../lib/image-graph'
import { SafeImage } from '../shared/safe-image'
import type {
  CanvasLinkHandlers,
  LinkRole,
  PortSide,
  SourceItem,
} from './link-types'
import { nodeAriaLabel } from './node-label'

const DRAG_THRESHOLD_PX = 4
const ARROWS: Record<string, [number, number]> = {
  ArrowLeft: [-1, 0],
  ArrowRight: [1, 0],
  ArrowUp: [0, -1],
  ArrowDown: [0, 1],
}

export type CanvasNodeProps = {
  node: ImageGraphNode
  /** The images this one is linked from (those on the canvas), for its name and the sources menu. */
  sources: readonly SourceItem[]
  /** Ports, the Link button and the menus are available (signed-in canvas). */
  canLink: boolean
  /** Refs of the images this one is linked from that are not on this canvas. */
  offCanvasIds: readonly string[]
  /** What this node is while a link is being made (`idle` when none is). */
  linkRole: LinkRole
  /** Why this node cannot be the other end of the link in progress. */
  linkReason: string | null
  /** Which side the link in progress starts from (names the targets). */
  linkSide: PortSide
  linkHandlers: CanvasLinkHandlers
  x: number
  y: number
  hosts: readonly string[]
  /** The selected model can edit images: without it there is no Edit button. */
  canEdit: boolean
  /** On the lineage (every ancestor of the hovered / focused node). */
  highlighted: boolean
  dragging: boolean
  /** Current zoom, read when a drag moves (a getter keeps the nodes from re-rendering on zoom). */
  getScale: () => number
  onOpen: (id: string) => void
  onEdit: (image: ImageGraphNode['image']) => void
  /** "Remove from canvas" (the image stays in the library). */
  onRemove: (image: ImageGraphNode['image']) => void
  /** "Add to canvas" for linked images that are not on it. */
  onAddSources: (ids: readonly string[]) => void
  onHover: (key: string | null) => void
  /** `keyboard`: the focus came from the keyboard (the view may pan to show the node). */
  onFocusNode: (key: string | null, keyboard: boolean) => void
  onDragStart: (key: string) => void
  onDrag: (key: string, x: number, y: number) => void
  onDragEnd: (key: string, x: number, y: number) => void
  onMoveBy: (key: string, dx: number, dy: number) => void
}

type DragState = {
  pointerId: number
  startX: number
  startY: number
  originX: number
  originY: number
  lastX: number
  lastY: number
  moved: boolean
}

function linkStateClass(
  role: LinkRole,
  node: ImageGraphNode,
  highlighted: boolean
): string {
  if (role === 'valid') return 'border-primary ring-2 ring-primary/60'
  if (role === 'anchor') return 'border-primary ring-2 ring-primary'
  if (role === 'invalid') return 'opacity-40'
  if (node.isFinal) return 'border-primary ring-1 ring-primary/50'
  if (highlighted) return 'border-primary/70 ring-2 ring-primary/40'
  return 'hover:border-foreground/30'
}

function cursorClass(dragging: boolean, role: LinkRole): string {
  if (dragging) return 'z-20 cursor-grabbing shadow-lg'
  if (role === 'valid') return 'cursor-pointer'
  if (role === 'invalid') return 'cursor-not-allowed'
  return 'cursor-grab'
}

/**
 * One image on the canvas: a fixed-size card with the thumbnail (through `SafeImage`), the prompt
 * as text and small text badges (`Showcase` / `Uploaded` / `Edited` / `Final` / `Source missing`;
 * never colour only). The card opens the image detail; `Edit` makes it the composer's source. Drag
 * it (pointer, 4 px threshold so a click still opens) or focus it and press Alt+Arrow to move it.
 * While dragging only this node's `x`, `y` change.
 */
export const CanvasNode = memo(function CanvasNode(props: CanvasNodeProps) {
  const { t } = useTranslation()
  const { node, linkHandlers, linkRole, x, y } = props
  const { image, key } = node
  const drag = useRef<DragState | null>(null)
  const suppressClick = useRef(false)

  const kind = nodeKindOf(image)
  const title = nodeTitle(
    image,
    kind === 'upload' ? t('Uploaded image') : t('Untitled image')
  )
  const sourceCount = props.sources.length + props.offCanvasIds.length

  const onPointerDown = (e: PointerEvent<HTMLDivElement>) => {
    const target = e.target as Element
    if (!e.currentTarget.contains(target)) return
    if (target.closest('[data-node-action]')) return
    if (e.pointerType === 'mouse' && e.button !== 0) return
    suppressClick.current = false
    drag.current = {
      pointerId: e.pointerId,
      startX: e.clientX,
      startY: e.clientY,
      originX: x,
      originY: y,
      lastX: x,
      lastY: y,
      moved: false,
    }
  }

  const onPointerMove = (e: PointerEvent<HTMLDivElement>) => {
    const d = drag.current
    if (!d || e.pointerId !== d.pointerId) return
    const dx = e.clientX - d.startX
    const dy = e.clientY - d.startY
    if (!d.moved) {
      if (Math.hypot(dx, dy) < DRAG_THRESHOLD_PX) return
      d.moved = true
      // Capture only now: capturing on pointerdown would send the click to this wrapper.
      try {
        e.currentTarget.setPointerCapture(e.pointerId)
      } catch {
        /* the pointer may already be gone */
      }
      props.onDragStart(key)
    }
    const k = props.getScale() || 1
    d.lastX = d.originX + dx / k
    d.lastY = d.originY + dy / k
    props.onDrag(key, d.lastX, d.lastY)
  }

  const finish = (e: PointerEvent<HTMLDivElement>) => {
    const d = drag.current
    if (!d || e.pointerId !== d.pointerId) return
    drag.current = null
    if (!d.moved) return
    try {
      e.currentTarget.releasePointerCapture(e.pointerId)
    } catch {
      /* already released */
    }
    // The click that follows a drag must not open the image.
    suppressClick.current = true
    window.setTimeout(() => {
      suppressClick.current = false
    }, 60)
    props.onDragEnd(key, d.lastX, d.lastY)
  }

  const onKeyDown = (e: KeyboardEvent<HTMLDivElement>) => {
    // Keys typed in a menu portaled out of the node still bubble through the React tree.
    if (!e.currentTarget.contains(e.target as Node)) return
    const plain = !e.altKey && !e.ctrlKey && !e.metaKey && !e.shiftKey
    if (props.canLink && plain && (e.key === 'l' || e.key === 'L')) {
      e.preventDefault()
      e.stopPropagation()
      linkHandlers.begin(key)
      return
    }
    if (!e.altKey || e.ctrlKey || e.metaKey) return
    const dir = ARROWS[e.key]
    if (!dir) return
    e.preventDefault()
    e.stopPropagation()
    props.onMoveBy(key, dir[0] * NODE_MOVE_STEP, dir[1] * NODE_MOVE_STEP)
  }

  const label = nodeAriaLabel(t, {
    title,
    kind,
    parentTitles: props.sources.map((s) => s.title),
    orphan: node.orphan,
    edits: node.childKeys.length,
    final: node.isFinal,
    depth: node.depth,
  })

  const linking = linkRole !== 'idle'
  let openLabel = label
  if (linkRole === 'anchor') {
    openLabel = t('Linking from here: {{title}}. Press to cancel', { title })
  } else if (linkRole === 'valid' && props.linkSide === 'out') {
    openLabel = t('Link to {{title}}', { title })
  } else if (linkRole === 'valid') {
    openLabel = t('Link from {{title}}', { title })
  } else if (linkRole === 'invalid') {
    openLabel = t('Cannot link {{title}}: {{reason}}', {
      title,
      reason: props.linkReason ?? '',
    })
  }

  return (
    <div
      data-canvas-interactive=''
      data-canvas-node={key}
      onPointerDown={onPointerDown}
      onPointerMove={onPointerMove}
      onPointerUp={finish}
      onPointerCancel={finish}
      onPointerEnter={() => props.onHover(key)}
      onPointerLeave={() => props.onHover(null)}
      onFocus={(e) =>
        props.onFocusNode(key, (e.target as Element).matches(':focus-visible'))
      }
      onBlur={(e) => {
        if (!e.currentTarget.contains(e.relatedTarget as Node | null)) {
          props.onFocusNode(null, false)
        }
      }}
      onKeyDown={onKeyDown}
      style={{
        width: NODE_W,
        height: NODE_H,
        transform: `translate(${x}px, ${y}px)`,
      }}
      className={cn(
        'group/node bg-card text-card-foreground has-[:focus-visible]:ring-ring/70 absolute top-0 left-0 touch-none rounded-xl border transition-[border-color,box-shadow,opacity] duration-150 has-[:focus-visible]:ring-2 motion-reduce:transition-none',
        cursorClass(props.dragging, linkRole),
        props.highlighted && 'z-10',
        linkStateClass(linkRole, node, props.highlighted)
      )}
    >
      <button
        type='button'
        data-image-id={image.id}
        aria-label={openLabel}
        aria-disabled={linkRole === 'invalid' ? true : undefined}
        onClick={(e) => {
          if (suppressClick.current) {
            e.preventDefault()
            return
          }
          if (linking) {
            linkHandlers.pick(key)
            return
          }
          props.onOpen(image.id)
        }}
        className='flex size-full cursor-[inherit] items-stretch overflow-hidden rounded-[inherit] text-left outline-none'
      >
        <span
          aria-hidden='true'
          className='bg-muted relative shrink-0 overflow-hidden'
          style={{ width: NODE_H, height: NODE_H }}
        >
          <SafeImage
            src={image.thumbUrl}
            hosts={props.hosts}
            alt=''
            width={image.width}
            height={image.height}
            fit='cover'
          />
        </span>
        <span
          aria-hidden='true'
          className='flex min-w-0 flex-1 flex-col gap-1 py-2 pr-2 pl-2.5'
        >
          <span className='flex max-h-5 flex-wrap gap-1 overflow-hidden'>
            {kind === 'upload' && (
              <Badge variant='outline'>{t('Uploaded')}</Badge>
            )}
            {kind === 'sample' && (
              <Badge variant='outline'>{t('Showcase')}</Badge>
            )}
            {kind === 'edited' && (
              <Badge variant='outline'>{t('Edited')}</Badge>
            )}
            {node.isFinal && (
              <Badge variant='default'>
                <Flag />
                {t('Final')}
              </Badge>
            )}
            {node.orphan && (
              <Badge variant='warning'>{t('Source missing')}</Badge>
            )}
          </span>
          <span className='line-clamp-2 text-xs leading-snug [overflow-wrap:anywhere]'>
            {title}
          </span>
        </span>
      </button>

      {props.canLink && (
        <>
          <Port
            side='in'
            nodeKey={key}
            visible={linking}
            handlers={linkHandlers}
          />
          <Port
            side='out'
            nodeKey={key}
            visible={linking}
            handlers={linkHandlers}
          />
        </>
      )}

      <div className='absolute right-1.5 bottom-1.5 flex items-center gap-0.5'>
        {props.canLink && sourceCount > 0 && (
          <SourcesMenu
            title={title}
            nodeKey={key}
            sources={props.sources}
            offCanvasIds={props.offCanvasIds}
            onUnlink={linkHandlers.unlink}
            onAddSources={props.onAddSources}
          />
        )}
        {props.canLink && (
          <Button
            type='button'
            variant='ghost'
            size='xs'
            data-node-action=''
            aria-label={t('Link from this image: {{title}}', { title })}
            aria-pressed={linkRole === 'anchor'}
            className={cn(
              linkRole === 'anchor' && 'bg-primary/15 text-primary'
            )}
            onClick={() => linkHandlers.begin(key)}
          >
            <Link2 aria-hidden='true' />
            {t('Link')}
          </Button>
        )}
        {props.canEdit && (
          <Button
            type='button'
            variant='ghost'
            size='xs'
            data-node-action=''
            aria-label={t('Edit this image: {{title}}', { title })}
            onClick={() => props.onEdit(image)}
          >
            <Pencil aria-hidden='true' />
            {t('Edit')}
          </Button>
        )}
        {props.canLink && (
          <DropdownMenu>
            <DropdownMenuTrigger
              render={<Button type='button' variant='ghost' size='icon-xs' />}
              data-node-action=''
              aria-label={t('More actions: {{title}}', { title })}
            >
              <Ellipsis aria-hidden='true' />
            </DropdownMenuTrigger>
            <DropdownMenuContent align='end' className='w-52'>
              <DropdownMenuItem onClick={() => props.onRemove(image)}>
                <ImageMinus aria-hidden='true' />
                {t('Remove from canvas')}
              </DropdownMenuItem>
            </DropdownMenuContent>
          </DropdownMenu>
        )}
      </div>
    </div>
  )
})

/** Unlink a source, or add the linked images that are not on the canvas. */
function SourcesMenu(props: {
  title: string
  nodeKey: string
  sources: readonly SourceItem[]
  offCanvasIds: readonly string[]
  onUnlink: (fromKey: string, toKey: string) => void
  onAddSources: (ids: readonly string[]) => void
}) {
  const { t } = useTranslation()
  const off = props.offCanvasIds
  return (
    <DropdownMenu>
      <DropdownMenuTrigger
        render={<Button type='button' variant='ghost' size='icon-xs' />}
        data-node-action=''
        aria-label={t('Linked sources of {{title}} ({{count}})', {
          title: props.title,
          count: props.sources.length + off.length,
        })}
      >
        <Unlink aria-hidden='true' />
      </DropdownMenuTrigger>
      <DropdownMenuContent align='start' className='w-64'>
        <DropdownMenuGroup>
          <DropdownMenuLabel>{t('Linked from')}</DropdownMenuLabel>
          {props.sources.map((src) => (
            <DropdownMenuItem
              key={src.key}
              aria-label={t('Unlink {{title}}', { title: src.title })}
              onClick={() => props.onUnlink(src.key, props.nodeKey)}
            >
              <Unlink aria-hidden='true' />
              <span className='min-w-0 flex-1 truncate'>{src.title}</span>
            </DropdownMenuItem>
          ))}
        </DropdownMenuGroup>
        {off.length > 0 && (
          <>
            <DropdownMenuSeparator />
            <DropdownMenuGroup>
              <DropdownMenuLabel>
                {t('Linked images not on this canvas: {{count}}', {
                  count: off.length,
                })}
              </DropdownMenuLabel>
              <DropdownMenuItem
                aria-label={t(
                  'Add the linked images to this canvas ({{count}})',
                  {
                    count: off.length,
                  }
                )}
                onClick={() => props.onAddSources(off)}
              >
                <ImagePlus aria-hidden='true' />
                {t('Add to canvas')}
              </DropdownMenuItem>
            </DropdownMenuGroup>
          </>
        )}
      </DropdownMenuContent>
    </DropdownMenu>
  )
}

/**
 * A round handle on the left (`in`) or right (`out`) edge of a node: press and drag to a node to
 * link. A 24 px hit area around a 10 px dot; shown on hover / focus of the node, always on touch
 * and while a link is in progress. Pointer-only (the keyboard path is the Link button and `L`),
 * so it is hidden from assistive technology and not focusable.
 */
function Port(props: {
  side: PortSide
  nodeKey: string
  visible: boolean
  handlers: CanvasLinkHandlers
}) {
  const active = useRef<number | null>(null)
  const { handlers } = props
  return (
    <span
      aria-hidden='true'
      data-node-action=''
      data-port={props.side}
      onPointerDown={(e) => {
        if (e.pointerType === 'mouse' && e.button !== 0) return
        e.preventDefault()
        e.stopPropagation()
        active.current = e.pointerId
        try {
          e.currentTarget.setPointerCapture(e.pointerId)
        } catch {
          /* the pointer may already be gone */
        }
        handlers.dragStart(props.nodeKey, props.side, e.clientX, e.clientY)
      }}
      onPointerMove={(e) => {
        if (active.current === e.pointerId) {
          handlers.dragMove(e.clientX, e.clientY)
        }
      }}
      onPointerUp={(e) => {
        if (active.current !== e.pointerId) return
        active.current = null
        try {
          e.currentTarget.releasePointerCapture(e.pointerId)
        } catch {
          /* already released */
        }
        handlers.dragEnd(e.clientX, e.clientY)
      }}
      onPointerCancel={(e) => {
        if (active.current !== e.pointerId) return
        active.current = null
        handlers.dragCancel()
      }}
      className={cn(
        'absolute top-1/2 z-10 flex size-6 -translate-y-1/2 cursor-crosshair items-center justify-center transition-opacity duration-100 group-focus-within/node:opacity-100 group-hover/node:opacity-100 motion-reduce:transition-none [@media(pointer:coarse)]:opacity-100',
        props.side === 'in' ? '-left-3' : '-right-3',
        props.visible ? 'opacity-100' : 'opacity-0'
      )}
    >
      <span className='border-primary bg-card size-2.5 rounded-full border-2' />
    </span>
  )
}
