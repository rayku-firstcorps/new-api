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
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
  type KeyboardEvent as ReactKeyboardEvent,
  type PointerEvent as ReactPointerEvent,
} from 'react'

import {
  DEFAULT_VIEWPORT,
  FIT_PADDING,
  ZOOM_STEP,
  clampZoom,
  fitToBounds,
  panBy,
  zoomAt,
  type Point,
  type Rect,
  type Viewport,
} from '../lib/image-graph'

export type CanvasSize = { width: number; height: number }

export type CanvasViewportBindings = {
  onPointerDown: (e: ReactPointerEvent<HTMLElement>) => void
  onPointerMove: (e: ReactPointerEvent<HTMLElement>) => void
  onPointerUp: (e: ReactPointerEvent<HTMLElement>) => void
  onPointerCancel: (e: ReactPointerEvent<HTMLElement>) => void
  onKeyDown: (e: ReactKeyboardEvent<HTMLElement>) => void
}

export type CanvasViewportApi = {
  viewport: Viewport
  size: CanvasSize
  /** True while the background is being dragged or pinched (for `cursor` and `will-change`). */
  interacting: boolean
  zoomIn: () => void
  zoomOut: () => void
  /** Back to 100%, keeping the centre of the viewport. */
  resetZoom: () => void
  /** Shows every visible node (or `bounds`, for a layout that has not been rendered yet). */
  fit: (bounds?: Rect | null) => void
  /** Pans (never zooms) so the world rectangle is in view; does nothing when it already is. */
  reveal: (rect: Rect) => void
  /** Stops following the automatic fit (called when a node starts to be dragged). */
  freeze: () => void
  /** Back to following the automatic fit (a different canvas was opened). */
  follow: () => void
  bindings: CanvasViewportBindings
}

const PAN_STEP = 64
const EMPTY_SIZE: CanvasSize = { width: 0, height: 0 }

/** Pointer position relative to `el`. */
function localPoint(el: HTMLElement, clientX: number, clientY: number): Point {
  const r = el.getBoundingClientRect()
  return { x: clientX - r.left, y: clientY - r.top }
}

/** Pixels of a wheel delta: lines and pages are converted to pixels. */
function wheelPixels(e: WheelEvent): number {
  if (e.deltaMode === 1) return e.deltaY * 16
  if (e.deltaMode === 2) return e.deltaY * 100
  return e.deltaY
}

const ARROW_PAN: Record<string, [number, number]> = {
  ArrowLeft: [PAN_STEP, 0],
  ArrowRight: [-PAN_STEP, 0],
  ArrowUp: [0, PAN_STEP],
  ArrowDown: [0, -PAN_STEP],
}

/**
 * Pan and zoom of the canvas: drag the background, arrow keys (when the canvas itself is focused),
 * wheel / trackpad pinch zoom around the pointer (a non-passive listener), `+` `-` `0` `F` keys,
 * two-finger pinch on touch. Nothing is animated, so reduced motion needs no special case. Until
 * the user moves the view it follows the automatic fit of `bounds` (the tree grows into view).
 * `element` is state (set through a callback ref), never a ref read during render.
 */
export function useCanvasViewport(args: {
  element: HTMLElement | null
  /** Bounds of the visible nodes, for the automatic fit and `fit()`. */
  bounds: Rect | null
}): CanvasViewportApi {
  const { element, bounds } = args
  const [size, setSize] = useState<CanvasSize>(EMPTY_SIZE)
  /** `null` = follow the automatic fit. */
  const [manual, setManual] = useState<Viewport | null>(null)
  const [interacting, setInteracting] = useState(false)

  const auto = useMemo(
    () =>
      size.width > 0
        ? fitToBounds(bounds, size, FIT_PADDING)
        : DEFAULT_VIEWPORT,
    [bounds, size]
  )
  const viewport = manual ?? auto

  const vpRef = useRef(viewport)
  const sizeRef = useRef(size)
  const boundsRef = useRef(bounds)
  useEffect(() => {
    vpRef.current = viewport
    sizeRef.current = size
    boundsRef.current = bounds
  }, [viewport, size, bounds])

  const commit = useCallback((next: Viewport) => {
    vpRef.current = next
    setManual(next)
  }, [])

  // Size of the viewport element.
  useEffect(() => {
    if (!element) return
    const measure = () => {
      const r = element.getBoundingClientRect()
      setSize((s) =>
        Math.round(s.width) === Math.round(r.width) &&
        Math.round(s.height) === Math.round(r.height)
          ? s
          : { width: r.width, height: r.height }
      )
    }
    if (typeof ResizeObserver === 'undefined') {
      measure()
      return
    }
    const ro = new ResizeObserver(measure)
    ro.observe(element)
    return () => ro.disconnect()
  }, [element])

  // Wheel zoom around the pointer. A native, non-passive listener so it can `preventDefault`.
  useEffect(() => {
    if (!element) return
    const onWheel = (e: WheelEvent) => {
      e.preventDefault()
      const factor = Math.exp(-wheelPixels(e) * (e.ctrlKey ? 0.01 : 0.0015))
      const at = localPoint(element, e.clientX, e.clientY)
      commit(zoomAt(vpRef.current, vpRef.current.k * factor, at))
    }
    element.addEventListener('wheel', onWheel, { passive: false })
    return () => element.removeEventListener('wheel', onWheel)
  }, [element, commit])

  const centre = useCallback(
    (): Point => ({
      x: sizeRef.current.width / 2,
      y: sizeRef.current.height / 2,
    }),
    []
  )
  const zoomBy = useCallback(
    (factor: number) =>
      commit(zoomAt(vpRef.current, vpRef.current.k * factor, centre())),
    [commit, centre]
  )
  const zoomIn = useCallback(() => zoomBy(ZOOM_STEP), [zoomBy])
  const zoomOut = useCallback(() => zoomBy(1 / ZOOM_STEP), [zoomBy])
  const resetZoom = useCallback(
    () => commit(zoomAt(vpRef.current, 1, centre())),
    [commit, centre]
  )
  const fit = useCallback(
    (target?: Rect | null) =>
      commit(
        fitToBounds(
          target === undefined ? boundsRef.current : target,
          sizeRef.current,
          FIT_PADDING
        )
      ),
    [commit]
  )
  const reveal = useCallback(
    (rect: Rect) => {
      const vp = vpRef.current
      const { width, height } = sizeRef.current
      if (width <= 0 || height <= 0) return
      const margin = 24
      const left = rect.x * vp.k + vp.x
      const top = rect.y * vp.k + vp.y
      const right = left + rect.width * vp.k
      const bottom = top + rect.height * vp.k
      const inside =
        left >= margin &&
        top >= margin &&
        right <= width - margin &&
        bottom <= height - margin
      if (inside) return
      commit({
        k: vp.k,
        x: width / 2 - (rect.x + rect.width / 2) * vp.k,
        y: height / 2 - (rect.y + rect.height / 2) * vp.k,
      })
    },
    [commit]
  )
  const freeze = useCallback(() => {
    if (manual === null) commit(vpRef.current)
  }, [manual, commit])

  const follow = useCallback(() => setManual(null), [])

  // ------------------------------------------------------------------ pointer: pan and pinch

  const pointers = useRef(new Map<number, Point>())
  const gesture = useRef<
    | { type: 'pan'; id: number; last: Point }
    | { type: 'pinch'; dist: number; mid: Point; vp: Viewport }
    | null
  >(null)

  const pinchState = (el: HTMLElement) => {
    const [a, b] = [...pointers.current.values()]
    if (!a || !b) return null
    const pa = localPoint(el, a.x, a.y)
    const pb = localPoint(el, b.x, b.y)
    return {
      dist: Math.max(1, Math.hypot(pa.x - pb.x, pa.y - pb.y)),
      mid: { x: (pa.x + pb.x) / 2, y: (pa.y + pb.y) / 2 },
    }
  }

  const onPointerDown = useCallback((e: ReactPointerEvent<HTMLElement>) => {
    const target = e.target as Element
    // Events of a menu or dialog portaled out of the canvas still bubble through the React tree.
    if (!e.currentTarget.contains(target)) return
    if (target.closest('[data-canvas-interactive]')) return
    if (e.pointerType === 'mouse' && e.button !== 0) return
    const el = e.currentTarget
    pointers.current.set(e.pointerId, { x: e.clientX, y: e.clientY })
    try {
      el.setPointerCapture(e.pointerId)
    } catch {
      /* the pointer may already be gone */
    }
    if (pointers.current.size === 2) {
      const p = pinchState(el)
      if (p) gesture.current = { type: 'pinch', ...p, vp: vpRef.current }
      setInteracting(true)
    } else if (pointers.current.size === 1) {
      gesture.current = {
        type: 'pan',
        id: e.pointerId,
        last: { x: e.clientX, y: e.clientY },
      }
      setInteracting(true)
      el.focus({ preventScroll: true })
    }
  }, [])

  const onPointerMove = useCallback(
    (e: ReactPointerEvent<HTMLElement>) => {
      const g = gesture.current
      if (!g || !pointers.current.has(e.pointerId)) return
      pointers.current.set(e.pointerId, { x: e.clientX, y: e.clientY })
      if (g.type === 'pan') {
        if (e.pointerId !== g.id) return
        const dx = e.clientX - g.last.x
        const dy = e.clientY - g.last.y
        g.last = { x: e.clientX, y: e.clientY }
        commit(panBy(vpRef.current, dx, dy))
        return
      }
      const p = pinchState(e.currentTarget)
      if (!p) return
      const k = clampZoom(g.vp.k * (p.dist / g.dist))
      // Keep the world point that was under the start midpoint under the current midpoint.
      const wx = (g.mid.x - g.vp.x) / g.vp.k
      const wy = (g.mid.y - g.vp.y) / g.vp.k
      commit({ k, x: p.mid.x - wx * k, y: p.mid.y - wy * k })
    },
    [commit]
  )

  const end = useCallback((e: ReactPointerEvent<HTMLElement>) => {
    if (!pointers.current.delete(e.pointerId)) return
    try {
      e.currentTarget.releasePointerCapture(e.pointerId)
    } catch {
      /* already released */
    }
    // After a pinch, a finger that stays down does not start a pan: lift both first.
    if (pointers.current.size === 0) {
      gesture.current = null
      setInteracting(false)
    } else if (gesture.current?.type === 'pinch') {
      gesture.current = null
    }
  }, [])

  const onKeyDown = useCallback(
    (e: ReactKeyboardEvent<HTMLElement>) => {
      if (e.ctrlKey || e.metaKey || e.altKey) return
      if (!e.currentTarget.contains(e.target as Node)) return
      const own = e.target === e.currentTarget
      const pan = ARROW_PAN[e.key]
      if (pan) {
        if (!own) return
        commit(panBy(vpRef.current, pan[0], pan[1]))
        e.preventDefault()
        return
      }
      if (e.key === '+' || e.key === '=') zoomIn()
      else if (e.key === '-' || e.key === '_') zoomOut()
      else if (e.key === '0') resetZoom()
      else if (e.key === 'f' || e.key === 'F') fit()
      else return
      e.preventDefault()
    },
    [zoomIn, zoomOut, resetZoom, fit, commit]
  )

  const bindings = useMemo<CanvasViewportBindings>(
    () => ({
      onPointerDown,
      onPointerMove,
      onPointerUp: end,
      onPointerCancel: end,
      onKeyDown,
    }),
    [onPointerDown, onPointerMove, end, onKeyDown]
  )

  return {
    viewport,
    size,
    interacting,
    zoomIn,
    zoomOut,
    resetZoom,
    fit,
    reveal,
    freeze,
    follow,
    bindings,
  }
}
