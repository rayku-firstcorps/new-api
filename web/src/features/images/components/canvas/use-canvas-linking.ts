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
import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { useTranslation } from 'react-i18next'
import { toast } from 'sonner'

import type {
  CanvasImages,
  CanvasLinkResult,
} from '../../hooks/use-canvas-images'
import { nodeTitle } from '../../lib/canvas-view'
import type { CanvasGraph, Point } from '../../lib/image-graph'
import { checkImageLink, linkMapOf } from '../../lib/image-links'
import type { GeneratedImage } from '../../types'
import { linkFailureText } from './link-copy'
import type {
  CanvasLinkHandlers,
  LinkState,
  PendingLink,
  PortSide,
} from './link-types'

/** A press on a port that moves less than this (client px) is a click, not a drag. */
const CLICK_SLOP_PX = 6
const NO_ROLES: ReadonlyMap<string, LinkState> = new Map()

export type CanvasLinkingOptions = {
  images: readonly GeneratedImage[]
  link: CanvasImages['link']
  unlink: CanvasImages['unlink']
  graph: CanvasGraph
  /** False for signed-out / read-only canvases: nothing can start. */
  enabled: boolean
  /** Client coordinates to world coordinates. */
  toWorld: (clientX: number, clientY: number) => Point
  /** Polite live-region text. */
  announce: (text: string) => void
  /** Moves keyboard focus to a node (after a wire button disappeared). */
  focusNode: (key: string) => void
}

export type CanvasLinking = {
  /** The link being made (`null` when none). */
  pending: PendingLink | null
  /** Role of every image node while linking; empty otherwise. */
  roles: ReadonlyMap<string, LinkState>
  handlers: CanvasLinkHandlers
  cancel: () => void
  /** Title of a node for the banner. */
  titleOf: (key: string) => string
}

/**
 * Binding and unbinding of images on the canvas, from the pointer (drag from a port, click a
 * wire's Unlink) and the keyboard (Link button / `L`, then choose a node; the sources menu).
 * Validity comes from `checkImageLink` on the loaded images; the change itself is
 * `useCanvasImages().link / unlink` (optimistic with rollback). Every outcome is a toast (with
 * Undo) and a live message. Prompts only appear in live messages, never in toasts.
 */
export function useCanvasLinking(options: CanvasLinkingOptions): CanvasLinking {
  const { images, link, unlink, graph, enabled, toWorld, announce, focusNode } =
    options
  const { t } = useTranslation()
  const [state, setState] = useState<PendingLink | null>(null)
  const stateRef = useRef<PendingLink | null>(null)
  const graphRef = useRef(graph)
  const rolesRef = useRef<ReadonlyMap<string, LinkState>>(NO_ROLES)
  useEffect(() => {
    graphRef.current = graph
  }, [graph])

  const setPending = useCallback((next: PendingLink | null) => {
    stateRef.current = next
    setState(next)
  }, [])

  // A link whose start node is gone (deleted, hidden) or a canvas that became read-only is dropped.
  const pending =
    enabled && state !== null && graph.byKey.get(state.anchor)?.type === 'image'
      ? state
      : null
  const anchor = pending?.anchor ?? null
  const side = pending?.side ?? null

  const linkMap = useMemo(() => linkMapOf(images), [images])
  const known = useMemo(() => new Set(images.map((i) => i.id)), [images])
  const roles = useMemo(() => {
    if (anchor === null || side === null) return NO_ROLES
    const map = new Map<string, LinkState>()
    for (const n of graph.nodes) {
      if (n.type !== 'image') continue
      if (n.key === anchor) {
        map.set(n.key, { role: 'anchor', error: null })
        continue
      }
      const [from, to] = side === 'out' ? [anchor, n.key] : [n.key, anchor]
      const check = checkImageLink(linkMap, known, from, to)
      map.set(
        n.key,
        check.ok
          ? { role: 'valid', error: null }
          : { role: 'invalid', error: check.error }
      )
    }
    return map
  }, [anchor, side, graph, linkMap, known])
  useEffect(() => {
    rolesRef.current = roles
  }, [roles])

  const uploaded = t('Uploaded image')
  const untitled = t('Untitled image')
  const titleOf = useCallback(
    (key: string): string => {
      const n = graphRef.current.byKey.get(key)
      if (n?.type !== 'image') return ''
      return nodeTitle(n.image, n.image.kind === 'upload' ? uploaded : untitled)
    },
    [uploaded, untitled]
  )

  // ------------------------------------------------------------------------- the change itself

  const changeRef = useRef<
    (
      kind: 'link' | 'unlink',
      from: string,
      to: string,
      isUndo: boolean
    ) => Promise<void>
  >(async () => {})
  const change = useCallback(
    async (
      kind: 'link' | 'unlink',
      from: string,
      to: string,
      isUndo: boolean
    ) => {
      const res: CanvasLinkResult =
        kind === 'link' ? await link(from, to) : await unlink(from, to)
      if (!res.ok) {
        const reason = linkFailureText(t, res.error)
        toast.error(reason)
        announce(t('Could not change the link. {{reason}}', { reason }))
        return
      }
      let message = t('Link removed')
      if (kind === 'link') message = isUndo ? t('Link restored') : t('Linked')
      toast.success(message, {
        action: isUndo
          ? undefined
          : {
              label: t('Undo'),
              onClick: () =>
                void changeRef.current(
                  kind === 'link' ? 'unlink' : 'link',
                  from,
                  to,
                  true
                ),
            },
      })
      announce(
        kind === 'link'
          ? t('Linked {{from}} to {{to}}', {
              from: titleOf(from),
              to: titleOf(to),
            })
          : t('Removed the link from {{from}} to {{to}}', {
              from: titleOf(from),
              to: titleOf(to),
            })
      )
    },
    [link, unlink, t, announce, titleOf]
  )
  useEffect(() => {
    changeRef.current = change
  }, [change])

  // ------------------------------------------------------------------------- link mode

  const cancel = useCallback(() => {
    if (stateRef.current === null) return
    setPending(null)
    announce(t('Linking cancelled'))
  }, [setPending, announce, t])

  const start = useCallback(
    (next: PendingLink) => {
      setPending(next)
      const title = titleOf(next.anchor)
      announce(
        next.side === 'out'
          ? t(
              'Linking from {{title}}. Choose the image it leads to, or press Escape to cancel.',
              { title }
            )
          : t(
              'Linking to {{title}}. Choose the image that leads to it, or press Escape to cancel.',
              { title }
            )
      )
    },
    [setPending, announce, titleOf, t]
  )

  /** Makes the link between the pending anchor and `key`; `keep`: stay in link mode when refused. */
  const resolve = useCallback(
    (p: PendingLink, key: string, keep: boolean) => {
      const role = rolesRef.current.get(key)
      if (role === undefined || role.role === 'anchor') return
      if (role.role === 'invalid') {
        const reason = linkFailureText(t, role.error ?? 'failed')
        toast.error(reason)
        announce(t('Could not change the link. {{reason}}', { reason }))
        if (!keep) setPending(null)
        return
      }
      setPending(null)
      const [from, to] = p.side === 'out' ? [p.anchor, key] : [key, p.anchor]
      void changeRef.current('link', from, to, false)
    },
    [t, announce, setPending]
  )

  const handlers = useMemo<CanvasLinkHandlers>(
    () => ({
      begin: (key) => {
        if (!enabled) return
        const p = stateRef.current
        if (p !== null && p.anchor === key) {
          cancel()
          return
        }
        if (graphRef.current.byKey.get(key)?.type !== 'image') return
        start({
          anchor: key,
          side: 'out',
          via: 'click',
          x: 0,
          y: 0,
          startX: 0,
          startY: 0,
        })
      },
      pick: (key) => {
        const p = stateRef.current
        if (p === null) return
        if (key === p.anchor) {
          cancel()
          return
        }
        resolve(p, key, true)
      },
      dragStart: (
        key: string,
        portSide: PortSide,
        clientX: number,
        clientY: number
      ) => {
        if (!enabled || graphRef.current.byKey.get(key)?.type !== 'image') {
          return
        }
        const w = toWorld(clientX, clientY)
        start({
          anchor: key,
          side: portSide,
          via: 'drag',
          x: w.x,
          y: w.y,
          startX: clientX,
          startY: clientY,
        })
      },
      dragMove: (clientX, clientY) => {
        const p = stateRef.current
        if (p === null || p.via !== 'drag') return
        const w = toWorld(clientX, clientY)
        setPending({ ...p, x: w.x, y: w.y })
      },
      dragEnd: (clientX, clientY) => {
        const p = stateRef.current
        if (p === null || p.via !== 'drag') return
        if (
          Math.hypot(clientX - p.startX, clientY - p.startY) < CLICK_SLOP_PX
        ) {
          // A click on the port: choose the other end with another click.
          setPending({ ...p, via: 'click' })
          return
        }
        const el = document.elementFromPoint(clientX, clientY)
        const key =
          el?.closest('[data-canvas-node]')?.getAttribute('data-canvas-node') ??
          null
        if (key === null || key === p.anchor) {
          setPending(null)
          announce(t('Linking cancelled'))
          return
        }
        resolve(p, key, false)
      },
      dragCancel: () => {
        if (stateRef.current?.via === 'drag') cancel()
      },
      unlink: (fromKey, toKey) => {
        if (!enabled) return
        focusNode(toKey)
        void changeRef.current('unlink', fromKey, toKey, false)
      },
    }),
    [
      enabled,
      start,
      cancel,
      resolve,
      toWorld,
      setPending,
      announce,
      focusNode,
      t,
    ]
  )

  const isPending = pending !== null
  useEffect(() => {
    if (!isPending) return
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') cancel()
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [isPending, cancel])

  return { pending, roles, handlers, cancel, titleOf }
}
