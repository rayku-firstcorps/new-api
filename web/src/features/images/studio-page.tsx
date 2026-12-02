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
import { useNavigate } from '@tanstack/react-router'
import { useCallback, useMemo, useRef, useState } from 'react'
import { useTranslation } from 'react-i18next'
import { toast } from 'sonner'

import { ConfirmDialog } from '@/components/confirm-dialog'
import { ErrorState } from '@/components/error-state'
import { handleServerError } from '@/lib/handle-server-error'

import { AccessNotice } from './components/access-notice'
import { ApiSnippet } from './components/api/api-snippet'
import { CanvasPanel } from './components/canvas/canvas-panel'
import { CanvasBar } from './components/canvas/history/canvas-bar'
import { CanvasHistorySheet } from './components/canvas/history/history-sheet'
import { ComposerPanel } from './components/composer/composer-panel'
import { ImageDetailDialog } from './components/detail/image-detail-dialog'
import { DeleteImagesDialog } from './components/gallery/delete-images-dialog'
import { ImagesFrame } from './components/images-frame'
import { JobList } from './components/jobs/job-list'
import { NextStepCard } from './components/jobs/next-step-card'
import { StudioFooter } from './components/studio/studio-footer'
import { IMAGES_PATHS } from './constants'
import { useCanvasSwitch } from './hooks/use-canvas-switch'
import { useComposerFill } from './hooks/use-composer-fill'
import { useComposerOptions } from './hooks/use-composer-options'
import { useGalleryDelete } from './hooks/use-gallery-delete'
import { useImageComposer } from './hooks/use-image-composer'
import { useImageConfig } from './hooks/use-image-config'
import { useImageIntent } from './hooks/use-image-intent'
import { useToggleFavorite } from './hooks/use-image-mutations'
import { useImageSubmit } from './hooks/use-image-submit'
import { useImagesAccess } from './hooks/use-images-access'
import { useJobControls } from './hooks/use-job-controls'
import { useJobTracker } from './hooks/use-job-tracker'
import { useNextStep } from './hooks/use-next-step'
import { useOwnImages } from './hooks/use-own-images'
import { useStudioCanvas } from './hooks/use-studio-canvas'
import { pendingJobsElsewhere } from './lib/canvas-history'
import { orderedImages } from './lib/image-graph'
import { cancelModeOf, jobToParams } from './lib/image-job-ui'
import type { StudioSearch } from './lib/search'
import type { GeneratedImage, ImageJob } from './types'

const NO_HOSTS: readonly string[] = []
const NO_SEARCH: StudioSearch = {}

/**
 * `/images`: the studio. From 1024px a left column (title, composer, the requests in progress and
 * the month summary) sits beside the canvas; below that everything is one column, with the "Use
 * the API" block at the bottom. The composer asks a visitor to sign in and an account without
 * credits to add some; the server decides at submit time. The canvas shows the viewer's active
 * canvas: the images made or picked, the requests in progress and the links between them. The
 * URL carries only image references (`?image=` opens the popup; `?edit=` / `?use=` are one-shot
 * arrivals from the gallery), never a prompt.
 */
export function ImagesStudioPage(props: { search?: StudioSearch }) {
  const { t } = useTranslation()
  const search = props.search ?? NO_SEARCH
  const navigate = useNavigate()
  const { access, signedIn } = useImagesAccess()
  const resolving = access === 'loading'
  const { config, isError, unavailable, refetch } = useImageConfig()
  const options = useComposerOptions({ config, signedIn })
  const composer = useImageComposer({
    models: options.models,
    maxPromptChars: config?.maxPromptChars ?? 32_000,
  })
  const tracker = useJobTracker({ signedIn })
  const canvas = useStudioCanvas({ signedIn, resolving, jobs: tracker.jobs })
  const submit = useImageSubmit({ onAccepted: (job) => tracker.track(job.id) })
  const controls = useJobControls(tracker.dismiss)
  const hosts = config?.showcaseHosts ?? NO_HOSTS

  const { applyParams, focusPrompt, setSourceRef } = composer
  const dropSource = useCallback(() => setSourceRef(null), [setSourceRef])
  const switcher = useCanvasSwitch({
    signedIn,
    canvas: canvas.canvas,
    jobs: tracker.jobs,
    flush: canvas.flush,
    onCleared: dropSource,
  })
  const { dismiss } = tracker
  const { submit: send } = submit
  const { group } = options
  const { canvasId } = canvas

  const onEditPrompt = useCallback(
    (job: ImageJob) => {
      applyParams(jobToParams(job))
      dismiss(job.id)
      focusPrompt()
    },
    [applyParams, dismiss, focusPrompt]
  )
  const onRetry = useCallback(
    (job: ImageJob) => {
      dismiss(job.id)
      void send(jobToParams(job), group, canvasId)
    },
    [dismiss, send, group, canvasId]
  )

  // ------------------------------------------------------------------- composer fill + intents

  const fill = useComposerFill({ composer, signedIn, pin: canvas.pin })
  const { usePrompt: fillPrompt } = fill
  const [arrivedByUse, setArrivedByUse] = useState(false)
  const onUse = useCallback(
    (image: GeneratedImage) => {
      setArrivedByUse(true)
      fillPrompt(image)
    },
    [fillPrompt]
  )
  useImageIntent({
    search,
    signedIn,
    resolving,
    ready: !options.loading && canvas.status === 'ready',
    onEdit: fill.editOnCanvas,
    onUse,
  })

  // First run: arrived with a sample's prompt and has no pictures yet -> a cost line by Generate.
  const ownImages = useOwnImages(signedIn)
  const firstRunHint =
    arrivedByUse && ownImages === 'none' && tracker.jobs.length === 0
  const nextStep = useNextStep({ jobs: tracker.jobs, signedIn, ownImages })

  // ------------------------------------------------------------------------- image detail

  const setOpenImage = useCallback(
    (image: string | undefined, replace: boolean) =>
      void navigate({
        to: IMAGES_PATHS.studio,
        search: (prev) => ({ ...prev, image }),
        replace,
      }),
    [navigate]
  )
  const openImage = useCallback(
    (id: string) => setOpenImage(id, false),
    [setOpenImage]
  )
  const showImage = useCallback(
    (id: string) => setOpenImage(id, true),
    [setOpenImage]
  )
  const closeImage = useCallback(
    () => setOpenImage(undefined, true),
    [setOpenImage]
  )

  const openId = search.image ?? null
  const { removeMembers, removeNode, tidy } = canvas
  const onRemoveNode = useCallback(
    (image: GeneratedImage) => void removeNode(image),
    [removeNode]
  )
  const onTidy = useCallback(() => void tidy(), [tidy])
  const afterDelete = useCallback(
    (gone: ReadonlySet<string>) => {
      removeMembers([...gone])
      if (openId && gone.has(openId)) closeImage()
    },
    [removeMembers, openId, closeImage]
  )
  const remove = useGalleryDelete(afterDelete)
  const favorite = useToggleFavorite()
  const toggleFavorite = (image: GeneratedImage) =>
    favorite.mutate(
      { id: image.id, favorite: !image.favorite },
      {
        onError: (error) =>
          handleServerError(error, t("Couldn't update favorite")),
      }
    )

  const handledMissing = useRef<string | null>(null)
  const onNotFound = useCallback(() => {
    if (handledMissing.current === openId) return
    handledMissing.current = openId
    toast.error(t('Image not found or no longer available'))
    closeImage()
  }, [openId, closeImage, t])

  const listed = useMemo(() => orderedImages(canvas.graph), [canvas.graph])
  const elsewhere = useMemo(
    () =>
      pendingJobsElsewhere(
        tracker.jobs.flatMap((entry) => (entry.job ? [entry.job] : [])),
        canvasId
      ),
    [tracker.jobs, canvasId]
  )

  // ------------------------------------------------------------------------- canvas actions

  const { stalledIds, recheck } = canvas
  const { cancelJob, stopWaiting } = controls
  const jobActions = useMemo(
    () => ({
      stalledIds,
      onCancel: (job: ImageJob) => {
        if (cancelModeOf(job) === 'cancel') cancelJob(job.id)
        else stopWaiting(job)
      },
      onRetry,
      onCheck: (jobId: string) => void recheck(jobId),
      onEditPrompt,
      onDismiss: dismiss,
    }),
    [
      stalledIds,
      recheck,
      cancelJob,
      stopWaiting,
      onRetry,
      onEditPrompt,
      dismiss,
    ]
  )

  const canEdit = signedIn && composer.model?.supportsEdit === true

  return (
    <ImagesFrame>
      <div className='space-y-6'>
        <div className='grid gap-6 lg:grid-cols-[360px_minmax(0,1fr)] lg:items-start xl:grid-cols-[380px_minmax(0,1fr)]'>
          <div className='min-w-0 space-y-4'>
            <header className='space-y-1'>
              <h1 className='text-2xl font-semibold tracking-tight'>
                {t('Images')}
              </h1>
              <p className='text-muted-foreground text-sm'>
                {t('Create and edit images with your own credits.')}
              </p>
            </header>

            <AccessNotice access={access} />

            <section aria-label={t('Composer')} className='min-w-0'>
              {isError && !unavailable ? (
                <ErrorState
                  className='min-h-0 py-6'
                  description={t("Couldn't load the image studio.")}
                  onRetry={() => void refetch()}
                />
              ) : (
                <ComposerPanel
                  access={access}
                  config={config}
                  options={options}
                  composer={composer}
                  submit={submit}
                  canvasId={canvasId}
                  firstRunHint={firstRunHint}
                />
              )}
            </section>

            <JobList
              jobs={tracker.jobs}
              onDismiss={tracker.dismiss}
              onRetry={onRetry}
              onEditPrompt={onEditPrompt}
            />

            {nextStep.imageRef !== null && (
              <NextStepCard
                imageRef={nextStep.imageRef}
                signedIn={signedIn}
                onEditOnCanvas={fill.editOnCanvas}
                onFinish={nextStep.finish}
              />
            )}

            <StudioFooter signedIn={signedIn} />
          </div>

          <CanvasPanel
            status={canvas.status}
            onRetry={canvas.retry}
            graph={canvas.graph}
            images={canvas.images}
            link={canvas.link}
            unlink={canvas.unlink}
            positions={canvas.positions}
            onMove={canvas.setPosition}
            onTidy={onTidy}
            hosts={hosts}
            canEdit={canEdit}
            readOnly={!signedIn}
            bar={
              signedIn && canvas.canvas ? (
                <CanvasBar
                  name={canvas.canvas.name}
                  canvasId={canvas.canvas.id}
                  version={canvas.canvas.version}
                  naming={switcher.naming}
                  onNamingDone={switcher.endNaming}
                  busy={switcher.busy}
                  atLimit={switcher.atLimit}
                  onHistory={() => switcher.setHistoryOpen(true)}
                  onNew={() => void switcher.newCanvas()}
                  announcement={switcher.announcement}
                  focusTick={switcher.focusTick}
                  ready={canvas.status === 'ready'}
                  blocked={switcher.historyOpen}
                  empty={canvas.canvas.items.length === 0}
                  contentKey={canvas.graph.nodes.length}
                  elsewhere={elsewhere}
                  moved={switcher.moved}
                  onSwitchMoved={() => void switcher.switchToMoved()}
                  onDismissMoved={switcher.dismissMoved}
                />
              ) : undefined
            }
            canvasKey={canvas.canvasId}
            memberIds={canvas.memberIds}
            missingCount={canvas.missingCount}
            onOpen={openImage}
            onEdit={fill.editOnCanvas}
            onRemove={onRemoveNode}
            onAddSources={canvas.addSources}
            jobActions={jobActions}
            className='min-h-[480px] lg:sticky lg:top-20 lg:h-[max(480px,calc(100svh_-_6rem))]'
            emptyClassName='lg:sticky lg:top-20'
          />
        </div>

        <ApiSnippet params={composer.params} />
      </div>

      <ImageDetailDialog
        imageId={openId}
        images={listed}
        hosts={hosts}
        signedIn={signedIn}
        resolving={resolving}
        keyboard={remove.ids === null && fill.replacing === null}
        onClose={closeImage}
        onNavigate={showImage}
        onNotFound={onNotFound}
        onToggleFavorite={toggleFavorite}
        onRequestDelete={(image) => remove.request([image.id])}
        onEditOnCanvas={fill.editOnCanvas}
        onUsePrompt={fill.usePrompt}
      />
      {signedIn && (
        <CanvasHistorySheet
          open={switcher.historyOpen}
          onOpenChange={switcher.setHistoryOpen}
          activeId={canvasId}
          hosts={hosts}
          busy={switcher.busy}
          focusTick={switcher.focusTick}
          onOpenCanvas={(id) => void switcher.openCanvas(id)}
          onNewCanvas={() => void switcher.newCanvas()}
        />
      )}
      <DeleteImagesDialog
        ids={remove.ids}
        pending={remove.pending}
        onConfirm={remove.confirm}
        onCancel={remove.cancel}
      />
      <ConfirmDialog
        open={fill.replacing !== null}
        onOpenChange={(open) => {
          if (!open) fill.cancelReplace()
        }}
        title={t('Replace your prompt?')}
        desc={t(
          'The prompt and settings of this image will replace what you have typed.'
        )}
        confirmText={t('Replace')}
        handleConfirm={fill.confirmReplace}
      />
    </ImagesFrame>
  )
}
