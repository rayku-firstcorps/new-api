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
import { useCallback, useMemo, useState } from 'react'
import { useTranslation } from 'react-i18next'
import { toast } from 'sonner'

import { CANVAS_ITEMS_MAX } from '../constants'
import { jobsForCanvas, sameList } from '../lib/canvas-view'
import { buildCanvasGraph } from '../lib/image-graph'
import type { GeneratedImage, ImageJob } from '../types'
import { imageKeys } from './query-keys'
import { useCanvasImages } from './use-canvas-images'
import { useCanvasState, type AddOutcome } from './use-canvas-state'
import type { TrackedJob } from './use-job-tracker'

export type StudioCanvasStatus = 'loading' | 'ready' | 'error'

/**
 * Everything the studio page needs from the canvas: the active canvas with its member images and
 * their links, the pending and failed requests of this canvas as ghost nodes, the graph, and the
 * actions with their toasts (pin an image, remove a node with Undo, add linked images). A signed-out
 * visitor gets an empty, read-only canvas and no request is made. Toasts never contain a prompt.
 */
export function useStudioCanvas(args: {
  signedIn: boolean
  /** The session is still resolving: the canvas shows its loading state. */
  resolving: boolean
  /** The requests this page tracks (any state); the ones of this canvas become ghost nodes. */
  jobs: readonly TrackedJob[]
}) {
  const { t } = useTranslation()
  const client = useQueryClient()
  const state = useCanvasState({ enabled: args.signedIn })
  const ready = state.status === 'ready'
  const images = useCanvasImages({
    enabled: ready,
    memberIds: state.members.ids,
  })
  const canvasId = state.canvas?.id ?? null

  // The jobs of this canvas, with a stable identity so the graph is not rebuilt on every render.
  const wanted = jobsForCanvas(
    args.jobs.flatMap((entry) => (entry.job ? [entry.job] : [])),
    canvasId
  )
  const [ghostJobs, setGhostJobs] = useState<ImageJob[]>([])
  if (!sameList(ghostJobs, wanted)) setGhostJobs(wanted)

  const stalledKey = args.jobs
    .filter((entry) => entry.unreachable)
    .map((entry) => entry.id)
    .join(',')
  const stalledIds = useMemo<ReadonlySet<string>>(
    () => new Set(stalledKey === '' ? [] : stalledKey.split(',')),
    [stalledKey]
  )

  const graph = useMemo(
    () => buildCanvasGraph(images.images, ghostJobs),
    [images.images, ghostJobs]
  )

  let status: StudioCanvasStatus = 'ready'
  let retry = () => {}
  if (args.resolving) status = 'loading'
  else if (state.status === 'loading') status = 'loading'
  else if (state.status === 'error') {
    status = 'error'
    retry = state.retry
  } else if (images.status !== 'ready') {
    status = images.status
    retry = images.retry
  }

  // ----------------------------------------------------------------------------- messages

  const { addToCanvas, removeFromCanvas } = state
  const { seed } = images

  const reportAdd = useCallback(
    (outcome: AddOutcome, retryAdd?: () => void) => {
      if (outcome.ok) return
      if (outcome.full) {
        toast.error(
          t(
            'This canvas is full ({{count}} images). Remove some images to add more.',
            { count: CANVAS_ITEMS_MAX }
          )
        )
        return
      }
      toast.error(t("Couldn't add the image to the canvas."), {
        action: retryAdd ? { label: t('Retry'), onClick: retryAdd } : undefined,
      })
    },
    [t]
  )

  const addIds = useCallback(
    async (ids: readonly string[]) => {
      if (canvasId === null) return
      const attempt = async (): Promise<void> => {
        const outcome = await addToCanvas(canvasId, ids)
        reportAdd(outcome, () => void attempt())
      }
      await attempt()
    },
    [canvasId, addToCanvas, reportAdd]
  )

  /** "Edit on canvas": the image is put on the canvas (and shown at once). */
  const pin = useCallback(
    (image: GeneratedImage) => {
      if (canvasId === null || state.members.set.has(image.id)) return
      seed([image])
      void addIds([image.id])
    },
    [canvasId, state.members.set, seed, addIds]
  )

  const addSources = useCallback(
    (ids: readonly string[]) => {
      void addIds(ids)
    },
    [addIds]
  )

  /** "Remove from canvas": the image stays in the library; Undo puts it back where it was. */
  const removeNode = useCallback(
    async (image: GeneratedImage) => {
      const target = canvasId
      if (target === null) return
      const res = await removeFromCanvas(image.id)
      if (!res.ok) {
        toast.error(t("Couldn't remove the image from the canvas."))
        return
      }
      const { item } = res
      toast(t('Removed from canvas'), {
        action: {
          label: t('Undo'),
          onClick: () => {
            const at =
              item.x !== null && item.y !== null
                ? { [image.id]: [item.x, item.y] as const }
                : {}
            seed([image])
            void addToCanvas(target, [image.id], at).then((outcome) => {
              if (outcome.ok) toast.success(t('Back on the canvas'))
              else reportAdd(outcome)
            })
          },
        },
      })
    },
    [canvasId, removeFromCanvas, addToCanvas, seed, reportAdd, t]
  )

  /** Asks the server again about a request whose polling gave up. */
  const recheck = useCallback(
    (jobId: string) =>
      client.invalidateQueries({ queryKey: imageKeys.job(jobId) }),
    [client]
  )

  return {
    status,
    retry,
    canvas: state.canvas,
    canvasId,
    graph,
    images: images.images,
    memberIds: state.members.set,
    missingCount: images.missingCount,
    positions: state.positions,
    setPosition: state.setPosition,
    tidy: state.tidy,
    removeMembers: state.removeMembers,
    flush: state.flush,
    link: images.link,
    unlink: images.unlink,
    stalledIds,
    pin,
    addSources,
    removeNode,
    recheck,
  }
}

export type StudioCanvas = ReturnType<typeof useStudioCanvas>
