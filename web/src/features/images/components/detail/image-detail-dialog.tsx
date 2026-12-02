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
import { Link } from '@tanstack/react-router'
import {
  ChevronLeft,
  ChevronRight,
  Download,
  Pencil,
  Quote,
  Star,
  Trash2,
} from 'lucide-react'
import { useEffect, type ReactNode } from 'react'
import { useTranslation } from 'react-i18next'

import { Dialog } from '@/components/dialog'
import { ErrorState } from '@/components/error-state'
import { Button } from '@/components/ui/button'
import { Skeleton } from '@/components/ui/skeleton'

import { useDetailImage } from '../../hooks/use-detail-image'
import { useImageDownload } from '../../hooks/use-image-download'
import { imageNeighbours } from '../../lib/image-detail'
import { imageIntentSearch } from '../../lib/image-intents'
import { aspectRatioStyle } from '../../lib/images'
import type { GeneratedImage } from '../../types'
import { SafeImage } from '../shared/safe-image'
import { DetailInfo } from './detail-info'

export type ImageDetailDialogProps = {
  /** From `?image=`; `null` = closed. */
  imageId: string | null
  /** The list the popup was opened from, in display order (previous / next, linked sources). */
  images: readonly GeneratedImage[]
  hosts: readonly string[]
  signedIn: boolean
  /** The session is still resolving. */
  resolving: boolean
  /** Arrow keys walk the list; off while another dialog sits on top. */
  keyboard: boolean
  onClose: () => void
  onNavigate: (id: string) => void
  /** The image does not exist (or is not the viewer's): the page says so and drops `?image=`. */
  onNotFound: () => void
  onToggleFavorite: (image: GeneratedImage) => void
  onRequestDelete: (image: GeneratedImage) => void
  /**
   * The studio page runs the two actions in place (the popup closes after them); without these
   * handlers they are links to the studio that carry only the image id (the gallery page).
   */
  onEditOnCanvas?: (image: GeneratedImage) => void
  onUsePrompt?: (image: GeneratedImage) => void
}

function isTypingTarget(target: EventTarget | null): boolean {
  if (!(target instanceof HTMLElement)) return false
  return (
    target.isContentEditable ||
    ['INPUT', 'TEXTAREA', 'SELECT'].includes(target.tagName)
  )
}

/**
 * The image popup (`?image=`): the picture, the prompt (plain text, with a copy button), the
 * parameters, the cost (a dash when unknown, never 0), the images it is linked from, and the
 * actions. "Edit on canvas" and "Use this prompt" are links to the studio that carry only the
 * image id. Favourite and Delete exist only for the viewer's own images. Left / right arrows walk
 * the loaded list.
 */
export function ImageDetailDialog(props: ImageDetailDialogProps) {
  const { t } = useTranslation()
  const open = props.imageId !== null
  const detail = useDetailImage({
    imageId: props.imageId,
    images: props.images,
    signedIn: props.signedIn,
    resolving: props.resolving,
  })
  const download = useImageDownload(props.hosts)
  const image = detail.image
  const neighbours = image ? imageNeighbours(props.images, image.id) : null
  const prevId = neighbours?.prevId ?? null
  const nextId = neighbours?.nextId ?? null
  const { onNavigate, onNotFound, keyboard } = props
  const status = detail.status

  useEffect(() => {
    if (status === 'not_found') onNotFound()
  }, [status, onNotFound])

  useEffect(() => {
    if (!open || !keyboard) return
    const onKey = (event: KeyboardEvent) => {
      if (event.defaultPrevented || event.ctrlKey || event.metaKey) return
      if (event.altKey || event.shiftKey || isTypingTarget(event.target)) return
      let target: string | null = null
      if (event.key === 'ArrowLeft') target = prevId
      else if (event.key === 'ArrowRight') target = nextId
      if (!target) return
      event.preventDefault()
      onNavigate(target)
    }
    // Capture phase: the dialog's own focus handling may stop the event before it bubbles.
    document.addEventListener('keydown', onKey, true)
    return () => document.removeEventListener('keydown', onKey, true)
  }, [open, keyboard, prevId, nextId, onNavigate])

  const own = image !== null && props.signedIn && !image.sample
  const editSearch = image ? imageIntentSearch('edit', image.id) : null
  const useSearch =
    image && image.prompt ? imageIntentSearch('use', image.id) : null

  let body: ReactNode
  if (image) {
    body = (
      <div className='grid gap-4 lg:grid-cols-[minmax(0,1fr)_320px]'>
        <div className='min-w-0 space-y-2'>
          {neighbours && neighbours.position !== null && (
            <div className='flex items-center justify-between gap-2'>
              <p className='text-muted-foreground text-sm' aria-live='polite'>
                {t('Image {{position}} of {{total}}', {
                  position: neighbours.position,
                  total: neighbours.total,
                })}
              </p>
              <div className='flex gap-1'>
                <Button
                  variant='outline'
                  size='icon-sm'
                  disabled={!prevId}
                  aria-label={t('Previous image')}
                  aria-keyshortcuts='ArrowLeft'
                  onClick={() => prevId && onNavigate(prevId)}
                >
                  <ChevronLeft aria-hidden='true' />
                </Button>
                <Button
                  variant='outline'
                  size='icon-sm'
                  disabled={!nextId}
                  aria-label={t('Next image')}
                  aria-keyshortcuts='ArrowRight'
                  onClick={() => nextId && onNavigate(nextId)}
                >
                  <ChevronRight aria-hidden='true' />
                </Button>
              </div>
            </div>
          )}
          <div
            className='bg-muted relative mx-auto max-h-[65dvh] w-full overflow-hidden rounded-lg'
            style={{ aspectRatio: aspectRatioStyle(image.width, image.height) }}
          >
            <SafeImage
              src={image.url}
              hosts={props.hosts}
              alt={t('Generated image')}
              width={image.width}
              height={image.height}
              fit='contain'
              loading='eager'
            />
          </div>
        </div>

        <DetailInfo
          image={image}
          own={own}
          images={props.images}
          onNavigate={onNavigate}
        />
      </div>
    )
  } else if (status === 'error') {
    body = (
      <ErrorState
        title={t("Couldn't load this image")}
        onRetry={() => void detail.retry()}
      />
    )
  } else {
    body = (
      <div
        role='status'
        aria-label={t('Loading image')}
        className='grid gap-4 lg:grid-cols-[minmax(0,1fr)_320px]'
      >
        <Skeleton className='aspect-square w-full' />
        <div className='space-y-3'>
          <Skeleton className='h-4 w-24' />
          <Skeleton className='h-20 w-full' />
          <Skeleton className='h-4 w-32' />
        </div>
      </div>
    )
  }

  const footer = image && (
    <div
      role='group'
      aria-label={t('Image actions')}
      className='flex w-full flex-wrap items-center gap-2 sm:justify-end'
    >
      {editSearch && (
        <Button
          variant='outline'
          size='sm'
          {...(props.onEditOnCanvas
            ? {
                onClick: () => {
                  props.onEditOnCanvas?.(image)
                  props.onClose()
                },
              }
            : { render: <Link to='/images' search={editSearch} /> })}
        >
          <Pencil aria-hidden='true' />
          {t('Edit on canvas')}
        </Button>
      )}
      {useSearch && (
        <Button
          variant='outline'
          size='sm'
          {...(props.onUsePrompt
            ? {
                onClick: () => {
                  props.onUsePrompt?.(image)
                  props.onClose()
                },
              }
            : { render: <Link to='/images' search={useSearch} /> })}
        >
          <Quote aria-hidden='true' />
          {t('Use this prompt')}
        </Button>
      )}
      <Button
        variant='outline'
        size='sm'
        disabled={download.isPending}
        onClick={() => download.mutate(image)}
      >
        <Download aria-hidden='true' />
        {t('Download')}
      </Button>
      {own && (
        <>
          <Button
            variant='outline'
            size='sm'
            aria-pressed={image.favorite}
            onClick={() => props.onToggleFavorite(image)}
          >
            <Star
              aria-hidden='true'
              className={image.favorite ? 'fill-current' : undefined}
            />
            {t('Favorite')}
          </Button>
          <Button
            variant='destructive'
            size='sm'
            onClick={() => props.onRequestDelete(image)}
          >
            <Trash2 aria-hidden='true' />
            {t('Delete')}
          </Button>
        </>
      )}
    </div>
  )

  return (
    <Dialog
      open={open}
      onOpenChange={(next) => {
        if (!next) props.onClose()
      }}
      title={t('Image details')}
      contentClassName='sm:max-w-5xl'
      footer={footer}
    >
      {body}
    </Dialog>
  )
}
