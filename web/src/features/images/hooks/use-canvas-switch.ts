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
import { useQueryClient } from '@tanstack/react-query'
import { useCallback, useEffect, useRef, useState } from 'react'
import { useTranslation } from 'react-i18next'
import { toast } from 'sonner'

import { getActiveCanvas } from '../api'
import { IMAGE_CANVASES_MAX } from '../constants'
import { movedElsewhere, pendingJobsOn } from '../lib/canvas-history'
import { canvasConflictOf, imageErrorCode } from '../lib/errors'
import { trackCanvasCleared, trackHistoryOpened } from '../lib/image-analytics'
import {
  canvasDisplayName,
  canvasLimitState,
  type ImageCanvas,
} from '../lib/image-canvases'
import { imageKeys } from './query-keys'
import { useCanvasHistory, useCanvasMutations } from './use-canvases'
import type { TrackedJob } from './use-job-tracker'

/**
 * Everything the studio does when the viewer changes canvas: New canvas (with its Undo toast),
 * opening one from History, and the "another tab opened a different canvas" notice. Only one of
 * these runs at a time, so a double click cannot make two canvases. Toasts and announcements may
 * name a canvas but never contain a prompt.
 *
 * - `flush` saves the node positions of the canvas being left before the switch;
 * - `onCleared` lets the page drop the composer's source image (the prompt and settings stay).
 */
export function useCanvasSwitch(args: {
  signedIn: boolean
  canvas: ImageCanvas | null
  jobs: readonly TrackedJob[]
  flush: () => Promise<void>
  onCleared: () => void
}) {
  const { t } = useTranslation()
  const client = useQueryClient()
  const mutations = useCanvasMutations()
  const { mutateAsync: clearAsync } = mutations.clear
  const { mutateAsync: openAsync } = mutations.open
  const { signedIn, canvas, jobs, flush, onCleared } = args

  const [historyOpen, setHistoryOpenState] = useState(false)
  const [busy, setBusy] = useState(false)
  const [announcement, setAnnouncement] = useState('')
  const [focusTick, setFocusTick] = useState(0)
  const [moved, setMoved] = useState<ImageCanvas | null>(null)
  // The canvas whose name field is open (right after it was started); it only applies while shown.
  const [namingId, setNamingId] = useState<string | null>(null)
  const busyRef = useRef(false)
  const historyRef = useRef(false)
  const checkingRef = useRef(false)
  const dismissedRef = useRef<string | null>(null)
  const aliveRef = useRef(true)

  // Toasts (Undo) call back into closures made earlier: they must see the canvas shown *now*.
  const shownIdRef = useRef<string | null>(canvas?.id ?? null)
  const shownId = canvas?.id ?? null
  useEffect(() => {
    shownIdRef.current = shownId
  }, [shownId])

  useEffect(() => {
    aliveRef.current = true
    return () => {
      aliveRef.current = false
    }
  }, [])

  // Shares History's first page, so the limit is known without another request.
  const list = useCanvasHistory('', signedIn)
  const total = list.data?.pages[0]?.total ?? 0
  const atLimit = canvasLimitState(total) === 'full'

  const untitled = t('Untitled canvas')
  const nameOf = useCallback(
    (c: Pick<ImageCanvas, 'name'>) => canvasDisplayName(c.name, untitled),
    [untitled]
  )

  /** Runs one switch at a time. */
  const exclusive = useCallback(async (job: () => Promise<void>) => {
    if (busyRef.current) return
    busyRef.current = true
    setBusy(true)
    try {
      await job()
    } finally {
      busyRef.current = false
      if (aliveRef.current) setBusy(false)
    }
  }, [])

  const refreshCanvases = useCallback(
    () => client.invalidateQueries({ queryKey: imageKeys.canvases() }),
    [client]
  )

  const setHistoryOpen = useCallback(
    (open: boolean) => {
      if (open && !signedIn) return
      if (open && !historyRef.current) trackHistoryOpened()
      historyRef.current = open
      setHistoryOpenState(open)
    },
    [signedIn]
  )

  // ------------------------------------------------------------------------------ open

  /** Opens a canvas from History (or Undo). Resolves whether it is the active canvas now. */
  const openCanvas = useCallback(
    async (id: string, quiet = false): Promise<boolean> => {
      if (shownIdRef.current === id) {
        setHistoryOpen(false)
        return true
      }
      let opened = false
      await exclusive(async () => {
        try {
          await flush()
          const next = await openAsync(id)
          opened = true
          setHistoryOpen(false)
          setMoved(null)
          setAnnouncement(
            t('Opened canvas "{{name}}".', { name: nameOf(next) })
          )
          setFocusTick((n) => n + 1)
        } catch (error) {
          if (quiet) return
          if (imageErrorCode(error) === 'IMAGE_NOT_FOUND') {
            toast.error(t('That canvas no longer exists.'))
            void refreshCanvases()
            return
          }
          toast.error(t("Couldn't open the canvas."))
        }
      })
      return opened
    },
    [exclusive, flush, openAsync, nameOf, refreshCanvases, setHistoryOpen, t]
  )

  // ----------------------------------------------------------------------------- clear

  const startNaming = useCallback((id: string) => {
    setNamingId(id)
    setFocusTick((n) => n + 1)
  }, [])
  const endNaming = useCallback(() => setNamingId(null), [])

  const undoClear = useCallback(
    async (previousId: string) => {
      const ok = await openCanvas(previousId, true)
      if (!ok) toast.error(t("Couldn't bring the canvas back."))
    },
    [openCanvas, t]
  )

  const clear = useCallback(async () => {
    if (!canvas) return
    const previous = canvas
    const pending = pendingJobsOn(
      jobs.flatMap((entry) => (entry.job ? [entry.job] : [])),
      previous.id
    )
    await exclusive(async () => {
      try {
        await flush()
        const result = await clearAsync(previous.id)
        if (result.reused) {
          // The canvas on screen is already a fresh one: just name it.
          setHistoryOpen(false)
          startNaming(result.canvas.id)
          return
        }
        onCleared()
        trackCanvasCleared()
        setHistoryOpen(false)
        setMoved(null)
        setAnnouncement(t('Started a new empty canvas.'))
        startNaming(result.canvas.id)
        const name = nameOf(previous)
        toast(t('New canvas started. "{{name}}" is in History.', { name }), {
          description:
            pending.length > 0
              ? t(
                  'Requests in progress will still add their images to "{{name}}".',
                  { name }
                )
              : undefined,
          action: {
            label: t('Undo'),
            onClick: () => void undoClear(previous.id),
          },
          cancel: {
            label: t('Open history'),
            onClick: () => setHistoryOpen(true),
          },
        })
      } catch (error) {
        if (canvasConflictOf(error)) {
          toast.error(
            t(
              'This canvas was changed in another tab. Showing the current one.'
            )
          )
          void refreshCanvases()
          return
        }
        if (imageErrorCode(error) === 'IMAGE_CANVAS_LIMIT') {
          setHistoryOpen(true)
          toast.error(
            t(
              'You have reached the limit of {{count}} canvases. Delete one in History to start a new one.',
              { count: IMAGE_CANVASES_MAX }
            )
          )
          return
        }
        toast.error(t("Couldn't start a new canvas."), {
          action: { label: t('Retry'), onClick: () => void clear() },
        })
      }
    })
  }, [
    canvas,
    jobs,
    exclusive,
    flush,
    clearAsync,
    onCleared,
    nameOf,
    undoClear,
    refreshCanvases,
    setHistoryOpen,
    startNaming,
    t,
  ])

  /** New canvas: an empty canvas on screen is already fresh, so it is only named. */
  const newCanvas = useCallback(async () => {
    if (!canvas || busyRef.current) return
    if (canvas.items.length > 0) {
      await clear()
      return
    }
    setHistoryOpen(false)
    startNaming(canvas.id)
  }, [canvas, clear, setHistoryOpen, startNaming])

  // ------------------------------------------------------------------- other tab notice

  useEffect(() => {
    if (!signedIn) return
    const check = async () => {
      if (document.visibilityState !== 'visible') return
      if (busyRef.current || checkingRef.current) return
      checkingRef.current = true
      try {
        const remote = await getActiveCanvas()
        if (!aliveRef.current || busyRef.current) return
        const shown =
          client.getQueryData<ImageCanvas>(imageKeys.activeCanvas())?.id ?? null
        setMoved(
          movedElsewhere({
            shownId: shown,
            remote,
            dismissedId: dismissedRef.current,
          })
        )
      } catch {
        // The notice is a convenience; a failed check changes nothing.
      } finally {
        checkingRef.current = false
      }
    }
    document.addEventListener('visibilitychange', check)
    return () => document.removeEventListener('visibilitychange', check)
  }, [signedIn, client])

  const dismissMoved = useCallback(() => {
    dismissedRef.current = moved?.id ?? null
    setMoved(null)
  }, [moved])

  const switchToMoved = useCallback(async () => {
    const next = moved
    if (!next) return
    await exclusive(async () => {
      await flush()
      client.setQueryData(imageKeys.activeCanvas(), next)
      client.setQueryData(imageKeys.canvas(next.id), next)
      void refreshCanvases()
      setMoved(null)
      setAnnouncement(t('Opened canvas "{{name}}".', { name: nameOf(next) }))
      setFocusTick((n) => n + 1)
    })
  }, [moved, exclusive, flush, client, refreshCanvases, nameOf, t])

  return {
    historyOpen,
    setHistoryOpen,
    busy,
    atLimit,
    newCanvas,
    naming: namingId !== null && namingId === shownId,
    endNaming,
    openCanvas,
    announcement,
    focusTick,
    /** The canvas another tab opened since this tab last looked, or `null`. */
    moved: moved !== null && moved.id !== canvas?.id ? moved : null,
    dismissMoved,
    switchToMoved,
  }
}

export type CanvasSwitch = ReturnType<typeof useCanvasSwitch>
