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
import { useCallback, useEffect, type FormEvent } from 'react'
import { useTranslation } from 'react-i18next'

import { Skeleton } from '@/components/ui/skeleton'
import { cn } from '@/lib/utils'

import type { useComposerOptions } from '../../hooks/use-composer-options'
import type { ImageComposer } from '../../hooks/use-image-composer'
import { useImageEstimate } from '../../hooks/use-image-estimate'
import type { useImageSubmit } from '../../hooks/use-image-submit'
import { useSourceUpload } from '../../hooks/use-source-upload'
import { useWideLayout } from '../../hooks/use-wide-layout'
import { COMPOSER_ROOT_ID } from '../../lib/image-composer'
import type { ImageAccess, ImageStudioConfig } from '../../types'
import {
  CoercedNotice,
  CostLine,
  FirstRunHint,
  GenerateButton,
  SubmitFailureNotice,
} from './composer-parts'
import { ParamFields } from './param-fields'
import { PromptField } from './prompt-field'
import { SourceField } from './source-field'

export type ComposerPanelProps = {
  access: ImageAccess
  config: ImageStudioConfig | null
  options: ReturnType<typeof useComposerOptions>
  composer: ImageComposer
  submit: ReturnType<typeof useImageSubmit>
  /** The canvas that receives the results (P11); `null` = the server's active canvas. */
  canvasId?: string | null
  /** First-time visitor who arrived with a prompt: show the cost and balance line. */
  firstRunHint?: boolean
}

/**
 * The composer: prompt, model, size, quality, number of images, an optional source image and the
 * submit button, laid out from its OWN width (narrow: one column ending in a full-width button;
 * wide: parameters in a row). Everything is validated here first, then again by the server.
 */
export function ComposerPanel(props: ComposerPanelProps) {
  const { t } = useTranslation()
  const [rootRef, wide] = useWideLayout()
  const { composer, options, config } = props
  const { params, model } = composer
  const generating = props.access === 'ok'
  const disabled = !generating || props.submit.pending
  const noModels = options.models.length === 0
  const { setSourceRef } = composer

  const clearSource = useCallback(() => setSourceRef(null), [setSourceRef])
  const upload = useSourceUpload({
    maxBytes: config?.maxUploadBytes ?? 10 * 1024 * 1024,
    onUploaded: setSourceRef,
    onCleared: clearSource,
  })

  // The source was dropped from outside (Clear canvas): release the uploaded file's preview too.
  const { clear: clearUpload } = upload
  const uploadReady = upload.state.status === 'ready'
  const noSource = params.sourceRef === null
  useEffect(() => {
    if (noSource && uploadReady) clearUpload()
  }, [noSource, uploadReady, clearUpload])

  const estimate = useImageEstimate({
    model: params.model,
    group: options.group,
    count: params.count,
    enabled: generating && params.model !== '',
  })

  const submit = useCallback(async () => {
    if (!generating || props.submit.pending || !composer.validate()) return
    await props.submit.submit(params, options.group, props.canvasId ?? null)
  }, [
    generating,
    props.submit,
    props.canvasId,
    composer,
    params,
    options.group,
  ])

  const onSubmit = (event: FormEvent) => {
    event.preventDefault()
    void submit()
  }

  if (options.loading) {
    return (
      <div aria-busy='true' className='space-y-3'>
        <Skeleton className='h-24 w-full' />
        <Skeleton className='h-8 w-full' />
        <Skeleton className='h-9 w-full' />
      </div>
    )
  }

  return (
    <form
      id={COMPOSER_ROOT_ID}
      ref={rootRef}
      data-wide={wide ? 'true' : undefined}
      noValidate
      className='space-y-3'
      onSubmit={onSubmit}
    >
      <PromptField
        value={params.prompt}
        onChange={composer.setPrompt}
        onSubmit={() => void submit()}
        maxChars={config?.maxPromptChars ?? 32_000}
        disabled={props.submit.pending}
        error={composer.errors.prompt}
      />

      {noModels ? (
        <p role='status' className='text-muted-foreground text-sm'>
          {options.failed
            ? t("Couldn't load your image models. Try again later.")
            : t('No image models are available yet.')}
        </p>
      ) : (
        <ParamFields
          wide={wide}
          disabled={props.submit.pending}
          models={options.models}
          model={model}
          params={params}
          errors={composer.errors}
          groups={options.groups}
          group={options.group}
          onModel={composer.setModel}
          onSize={composer.setSize}
          onQuality={composer.setQuality}
          onCount={composer.setCount}
          onGroup={options.setGroup}
        />
      )}

      <CoercedNotice changed={composer.changed} />

      {model?.supportsEdit && props.access !== 'signed_out' && (
        <SourceField
          upload={upload.state}
          sourceRef={params.sourceRef}
          hosts={config?.showcaseHosts ?? []}
          maxBytes={config?.maxUploadBytes ?? 10 * 1024 * 1024}
          disabled={disabled}
          onFile={(file) => void upload.select(file)}
          onClear={upload.clear}
        />
      )}

      <div
        className={cn('space-y-3', wide && 'flex items-end gap-4 space-y-0')}
      >
        {generating && !noModels && (
          <div className={cn(wide ? 'flex-1' : undefined)}>
            <CostLine usd={estimate} />
          </div>
        )}
        <div className={cn(wide ? 'w-56 shrink-0' : undefined)}>
          <GenerateButton
            access={props.access}
            editing={params.sourceRef !== null}
            pending={props.submit.pending}
            noModels={noModels}
          />
        </div>
      </div>

      {props.firstRunHint === true && generating && !noModels && (
        <FirstRunHint usd={estimate} />
      )}

      <SubmitFailureNotice failure={props.submit.failure} />
    </form>
  )
}
