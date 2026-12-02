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

import { membersOf, withLinkSources } from '../lib/canvas-view'
import { linkErrorOf } from '../lib/errors'
import { trackLinkCreated } from '../lib/image-analytics'
import {
  checkImageLink,
  linkMapOf,
  type ImageLinkError,
} from '../lib/image-links'
import type { GeneratedImage } from '../types'
import { useImagesByRefs } from './use-image-library'
import {
  useImageLinks,
  useLinkImages,
  useUnlinkImages,
} from './use-image-links'

export type CanvasImagesStatus = 'loading' | 'ready' | 'error'

/** Why a link change did not happen: a rule of the graph, or a request that failed. */
export type CanvasLinkFailure = ImageLinkError | 'failed'
export type CanvasLinkResult =
  | { ok: true }
  | { ok: false; error: CanvasLinkFailure }

const EMPTY: GeneratedImage[] = []

/**
 * The member images of the active canvas, with their links. Both come from one exact lookup each
 * (`?refs=`), kept on screen while a new member list loads. The sources of every image are the
 * link map's (links are global; the map is the whole truth once loaded), so a link made or removed
 * here is visible at once (the link mutations update the cached map optimistically and roll back
 * on failure).
 *
 * `seed` shows an image we already hold before the lookup returns (a picked source). `link` and
 * `unlink` check the rules of the graph on the loaded images first (`checkImageLink`); the server
 * checks them again.
 */
export function useCanvasImages(args: {
  enabled: boolean
  memberIds: readonly string[]
}) {
  const { enabled, memberIds } = args
  const images = useImagesByRefs(memberIds, enabled)
  const links = useImageLinks(memberIds, enabled)
  const [seeded, setSeeded] = useState<readonly GeneratedImage[]>(EMPTY)

  const fetched = images.data
  const linkMap = links.data
  const loaded = useMemo(() => {
    const byId = new Map<string, GeneratedImage>()
    for (const image of fetched ?? EMPTY) byId.set(image.id, image)
    for (const image of seeded) {
      if (!byId.has(image.id)) byId.set(image.id, image)
    }
    return [...byId.values()]
  }, [fetched, seeded])

  const members = useMemo(
    () => membersOf(memberIds, loaded),
    [memberIds, loaded]
  )
  const withLinks = useMemo(
    () => withLinkSources(members.images, linkMap),
    [members.images, linkMap]
  )

  const latest = useRef(withLinks)
  useEffect(() => {
    latest.current = withLinks
  }, [withLinks])

  const seed = useCallback((incoming: readonly GeneratedImage[]) => {
    setSeeded((cur) => {
      const have = new Set(cur.map((image) => image.id))
      const added = incoming.filter((image) => !have.has(image.id))
      return added.length === 0 ? cur : [...cur, ...added]
    })
  }, [])

  const { mutateAsync: linkRequest } = useLinkImages()
  const { mutateAsync: unlinkRequest } = useUnlinkImages()

  const link = useCallback(
    async (fromId: string, toId: string): Promise<CanvasLinkResult> => {
      const list = latest.current
      const checked = checkImageLink(
        linkMapOf(list),
        new Set(list.map((image) => image.id)),
        fromId,
        toId
      )
      if (!checked.ok) return { ok: false, error: checked.error }
      try {
        await linkRequest({ fromRef: fromId, toRef: toId })
        trackLinkCreated()
        return { ok: true }
      } catch (error) {
        return { ok: false, error: linkErrorOf(error) ?? 'failed' }
      }
    },
    [linkRequest]
  )

  const unlink = useCallback(
    async (fromId: string, toId: string): Promise<CanvasLinkResult> => {
      const target = latest.current.find((image) => image.id === toId)
      if (!target) return { ok: false, error: 'link_missing' }
      try {
        await unlinkRequest({ fromRef: fromId, toRef: toId })
        return { ok: true }
      } catch {
        return { ok: false, error: 'failed' }
      }
    },
    [unlinkRequest]
  )

  const retry = images.refetch
  let status: CanvasImagesStatus = 'ready'
  if (enabled && memberIds.length > 0) {
    if (images.isPending) status = 'loading'
    else if (images.isError && fetched === undefined) status = 'error'
  }
  // A member without an image is only "missing" once the lookup has finished.
  const settled = !images.isPlaceholderData && !images.isFetching

  return {
    status,
    /** The loaded member images in member order, sources from the link map. */
    images: withLinks,
    missingCount: status === 'ready' && settled ? members.missingIds.length : 0,
    retry: () => void retry(),
    seed,
    link,
    unlink,
  }
}

export type CanvasImages = ReturnType<typeof useCanvasImages>
