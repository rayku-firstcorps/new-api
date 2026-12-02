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
import { useNavigate, useRouterState } from '@tanstack/react-router'
import { useEffect, useRef, useState } from 'react'
import { useTranslation } from 'react-i18next'
import { toast } from 'sonner'

import { IMAGES_PATHS } from '../constants'
import { trackIntentUsed } from '../lib/image-analytics'
import {
  IMAGE_INTENT_KEYS,
  parseImageIntent,
  type ImageIntent,
} from '../lib/image-intents'
import type { StudioSearch } from '../lib/search'
import type { GeneratedImage } from '../types'
import { useDetailImage } from './use-detail-image'

/**
 * The studio's arrival intent (`/images?edit=<ref>` / `?use=<ref>`, sent by the gallery page).
 * The parameters are removed from the address bar right away (`replace`, so a reload never
 * repeats them and other parameters stay); a well-formed reference is then fetched once the
 * composer and the canvas are `ready` and the matching handler runs. A malformed value is ignored
 * (and dropped from the address bar), a missing image shows one toast. Only references travel in
 * the URL, never prompts.
 */
export function useImageIntent(args: {
  search: StudioSearch
  signedIn: boolean
  /** The session is still resolving. */
  resolving: boolean
  /** The composer can take the image now (models loaded); the intent waits for it. */
  ready: boolean
  /** `?edit=`: make the image the composer's source (pinned on the canvas) and focus the prompt. */
  onEdit: (image: GeneratedImage) => void
  /** `?use=`: fill the prompt and the parameters from the image. */
  onUse: (image: GeneratedImage) => void
}) {
  const { t } = useTranslation()
  const navigate = useNavigate()
  const searchStr = useRouterState({ select: (s) => s.location.searchStr })
  const [pending, setPending] = useState<ImageIntent | null>(() =>
    parseImageIntent(args.search)
  )

  // A new intent while the page is open (a link to `/images?edit=…`).
  const arrived = parseImageIntent(args.search)
  const arrivedKey = arrived ? `${arrived.kind}:${arrived.id}` : null
  const seen = useRef(arrivedKey)
  useEffect(() => {
    if (arrivedKey === seen.current) return
    seen.current = arrivedKey
    if (arrived) setPending(arrived)
  }, [arrivedKey, arrived])

  // Remove the intent from the URL once, whatever it held.
  const params = new URLSearchParams(searchStr)
  const inUrl = IMAGE_INTENT_KEYS.some((key) => params.has(key))
  useEffect(() => {
    if (!inUrl) return
    void navigate({
      to: IMAGES_PATHS.studio,
      search: (prev) => ({ ...prev, edit: undefined, use: undefined }),
      replace: true,
    })
  }, [inUrl, navigate])

  const detail = useDetailImage({
    imageId: pending?.id ?? null,
    images: [],
    signedIn: args.signedIn,
    resolving: args.resolving,
  })
  const { image, status } = detail
  const { ready, onEdit, onUse } = args

  useEffect(() => {
    if (pending === null) return
    if (status === 'not_found') {
      setPending(null)
      toast.error(t('Image not found or no longer available'))
      return
    }
    if (status === 'error') {
      setPending(null)
      return
    }
    if (status !== 'ready' || !image || !ready) return
    setPending(null)
    trackIntentUsed(pending.kind)
    if (pending.kind === 'edit') onEdit(image)
    else onUse(image)
  }, [pending, status, image, ready, onEdit, onUse, t])
}
