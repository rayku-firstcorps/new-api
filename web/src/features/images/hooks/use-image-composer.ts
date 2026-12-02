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

import {
  COMPOSER_FIELD_ATTR,
  COMPOSER_ROOT_ID,
  firstInvalidField,
} from '../lib/image-composer'
import {
  coerceParamsForModel,
  defaultImageParams,
  validateImageParams,
  type CoercedField,
  type ImageParamErrors,
  type ImageParamField,
} from '../lib/images'
import type { ImageModelConfig, ImageParams } from '../types'

type Draft = {
  prompt: string
  model: string | null
  size: string | null
  quality: string | null
  count: number | null
  sourceRef: string | null
}

const EMPTY_DRAFT: Draft = {
  prompt: '',
  model: null,
  size: null,
  quality: null,
  count: null,
  sourceRef: null,
}

const EMPTY_PARAMS: ImageParams = {
  model: '',
  prompt: '',
  size: '',
  quality: '',
  count: 1,
  sourceRef: null,
}

/** Moves focus to a composer field through the DOM contract (the hook holds no refs). */
export function focusComposerField(field: ImageParamField) {
  const root = document.querySelector(`#${COMPOSER_ROOT_ID}`)
  root
    ?.querySelector<HTMLElement>(`[${COMPOSER_FIELD_ATTR}="${field}"]`)
    ?.focus()
}

/**
 * The composer's form state. The draft only stores what the user chose; the effective params are
 * derived on every render from the available models, so a model that disappears or a size the
 * model does not offer can never leave an invalid request behind. Validation messages stay hidden
 * until the first submit attempt. Nothing here touches the URL or any storage.
 */
export function useImageComposer(args: {
  models: readonly ImageModelConfig[]
  maxPromptChars: number
}) {
  const { models, maxPromptChars } = args
  const [draft, setDraft] = useState<Draft>(EMPTY_DRAFT)
  const [attempted, setAttempted] = useState(false)
  const [changed, setChanged] = useState<CoercedField[]>([])

  const model = models.find((m) => m.model === draft.model) ?? models[0]
  let params = EMPTY_PARAMS
  if (model) {
    const base = defaultImageParams(model, draft.prompt)
    params = coerceParamsForModel(
      {
        ...base,
        size: draft.size ?? base.size,
        quality: draft.quality ?? base.quality,
        count: draft.count ?? base.count,
        sourceRef: draft.sourceRef,
      },
      model
    ).params
  }

  const errors: ImageParamErrors = validateImageParams(params, model, {
    maxPromptChars,
  })
  const visibleErrors: ImageParamErrors = attempted ? errors : {}

  const setPrompt = useCallback((prompt: string) => {
    setDraft((d) => ({ ...d, prompt }))
  }, [])
  const setSize = useCallback((size: string) => {
    setChanged([])
    setDraft((d) => ({ ...d, size }))
  }, [])
  const setQuality = useCallback((quality: string) => {
    setChanged([])
    setDraft((d) => ({ ...d, quality }))
  }, [])
  const setCount = useCallback((count: number) => {
    setChanged([])
    setDraft((d) => ({ ...d, count }))
  }, [])
  const setSourceRef = useCallback((sourceRef: string | null) => {
    setDraft((d) => ({ ...d, sourceRef }))
  }, [])

  /** Switching model keeps the prompt; a value the new model lacks falls back and is reported. */
  const setModel = useCallback(
    (name: string) => {
      const next = models.find((m) => m.model === name)
      if (!next) return
      const result = coerceParamsForModel({ ...params, model: name }, next)
      setChanged(result.changed)
      setDraft((d) => ({
        ...d,
        model: name,
        size: result.params.size,
        quality: result.params.quality,
        count: result.params.count,
        sourceRef: result.params.sourceRef,
      }))
    },
    [models, params]
  )

  /** Fills the form from a job or an image ("Edit prompt", "Use this prompt"). */
  const applyParams = useCallback((patch: Partial<ImageParams>) => {
    setChanged([])
    setDraft((d) => ({
      prompt: patch.prompt ?? d.prompt,
      model: patch.model ?? d.model,
      size: patch.size ?? d.size,
      quality: patch.quality ?? d.quality,
      count: patch.count ?? d.count,
      sourceRef: patch.sourceRef === undefined ? d.sourceRef : patch.sourceRef,
    }))
  }, [])

  const focusPrompt = useCallback(() => focusComposerField('prompt'), [])

  /** Marks the first submit attempt; returns whether the params are valid (else focuses the first problem). */
  const validate = useCallback((): boolean => {
    setAttempted(true)
    const field = firstInvalidField(errors)
    if (field === null) return true
    focusComposerField(field)
    return false
  }, [errors])

  return {
    params,
    model,
    errors: visibleErrors,
    isValid: Object.keys(errors).length === 0,
    /** Fields the last model switch had to change (to say "Size changed to ..."). */
    changed,
    setPrompt,
    setModel,
    setSize,
    setQuality,
    setCount,
    setSourceRef,
    applyParams,
    focusPrompt,
    validate,
  }
}

export type ImageComposer = ReturnType<typeof useImageComposer>
