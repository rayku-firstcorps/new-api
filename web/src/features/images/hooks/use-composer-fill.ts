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
import { useCallback, useState } from 'react'

import type { GeneratedImage } from '../types'
import type { ImageComposer } from './use-image-composer'

/** The fields of an image that fill the composer; a showcase image may lack some (they are skipped). */
function paramsOf(image: GeneratedImage) {
  return {
    prompt: image.prompt,
    ...(image.model !== '' && { model: image.model }),
    ...(image.size !== '' && { size: image.size }),
    ...(image.quality !== '' && { quality: image.quality }),
    sourceRef: null,
  }
}

/**
 * The two ways an image fills the composer, shared by the canvas nodes, the detail popup and the
 * `?edit=` / `?use=` arrival:
 * - `editOnCanvas`: the image becomes the edit source, is pinned on the canvas (signed-in viewers)
 *   and the prompt is focused;
 * - `usePrompt`: the prompt and the parameters are copied (a draft prompt is only replaced after
 *   `replacing` has been confirmed with `confirmReplace`).
 * A prompt is only ever copied in memory: it never reaches the URL or storage.
 */
export function useComposerFill(args: {
  composer: ImageComposer
  signedIn: boolean
  /** Puts an image on the canvas (a no-op when it is there already). */
  pin: (image: GeneratedImage) => void
}) {
  const { composer, signedIn, pin } = args
  const { setSourceRef, applyParams, focusPrompt } = composer
  const draft = composer.params.prompt
  const [replacing, setReplacing] = useState<GeneratedImage | null>(null)

  // The dialog that triggered the action restores its own focus first.
  const focusSoon = useCallback(() => {
    window.setTimeout(focusPrompt, 0)
  }, [focusPrompt])

  const editOnCanvas = useCallback(
    (image: GeneratedImage) => {
      setSourceRef(image.id)
      if (signedIn) pin(image)
      focusSoon()
    },
    [setSourceRef, signedIn, pin, focusSoon]
  )

  const usePrompt = useCallback(
    (image: GeneratedImage) => {
      if (draft.trim() !== '') {
        setReplacing(image)
        return
      }
      applyParams(paramsOf(image))
      focusSoon()
    },
    [draft, applyParams, focusSoon]
  )

  const confirmReplace = useCallback(() => {
    if (replacing) applyParams(paramsOf(replacing))
    setReplacing(null)
    focusSoon()
  }, [replacing, applyParams, focusSoon])
  const cancelReplace = useCallback(() => setReplacing(null), [])

  return {
    editOnCanvas,
    usePrompt,
    replacing,
    confirmReplace,
    cancelReplace,
  }
}
