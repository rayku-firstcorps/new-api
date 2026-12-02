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
import { ImagePlus, X } from 'lucide-react'
import { useRef, useState } from 'react'
import { useTranslation } from 'react-i18next'

import { Button } from '@/components/ui/button'
import { Spinner } from '@/components/ui/spinner'
import { toIntlLocale } from '@/i18n/languages'
import { formatBytes } from '@/lib/format'
import { cn } from '@/lib/utils'

import { useDetailImage } from '../../hooks/use-detail-image'
import type { SourceUpload } from '../../hooks/use-source-upload'
import { COMPOSER_FIELD_ATTR } from '../../lib/image-composer'
import { IMAGE_UPLOAD_MIMES } from '../../lib/image-upload'
import { SafeImage } from '../shared/safe-image'

export type SourceFieldProps = {
  upload: SourceUpload
  /** The edit source in the form: an uploaded image or one chosen elsewhere (`?edit=`). */
  sourceRef: string | null
  hosts: readonly string[]
  maxBytes: number
  disabled: boolean
  onFile: (file: File) => void
  onClear: () => void
}

/** A source chosen elsewhere (an image of the library or the showcase): its thumbnail, via SafeImage. */
function RefThumb(props: { sourceRef: string; hosts: readonly string[] }) {
  const { t } = useTranslation()
  const { image } = useDetailImage({
    imageId: props.sourceRef,
    images: [],
    signedIn: true,
    resolving: false,
  })
  if (!image) return <div className='bg-muted size-12 shrink-0 rounded-md' />
  return (
    <div className='bg-muted relative size-12 shrink-0 overflow-hidden rounded-md'>
      <SafeImage
        src={image.thumbUrl}
        hosts={props.hosts}
        alt={t('Source image')}
        width={image.width}
        height={image.height}
      />
    </div>
  )
}

/**
 * Where an edit starts: choose or drop a PNG, JPEG or WebP, or keep the image chosen from the
 * gallery. The chosen file is checked by its first bytes before it is sent; the preview is one
 * object URL (the single place an image is shown without `SafeImage`) revoked by the upload hook.
 * Only shown for models that can edit.
 */
export function SourceField(props: SourceFieldProps) {
  const { t, i18n } = useTranslation()
  const locale = toIntlLocale(i18n.resolvedLanguage || i18n.language)
  const input = useRef<HTMLInputElement>(null)
  const [dragging, setDragging] = useState(false)
  const busy =
    props.upload.status === 'checking' || props.upload.status === 'uploading'
  const localPreview =
    props.upload.previewUrl !== null &&
    (props.upload.imageId === props.sourceRef || busy)
      ? props.upload.previewUrl
      : null
  const hasSource = props.sourceRef !== null || busy

  let errorText: string | null = null
  if (props.upload.error === 'source_type') {
    errorText = t('Use a PNG, JPEG or WebP image.')
  } else if (props.upload.error === 'source_too_large') {
    errorText = t('The image is larger than {{size}}.', {
      size: formatBytes(props.maxBytes, locale),
    })
  } else if (props.upload.error === 'upload_failed') {
    errorText = t("The image couldn't be uploaded. Try again.")
  }

  if (hasSource) {
    return (
      <div className='flex items-center gap-3 rounded-lg border p-2'>
        {localPreview ? (
          <img
            src={localPreview}
            alt={t('Source image')}
            className='size-12 shrink-0 rounded-md object-cover'
            draggable={false}
          />
        ) : (
          props.sourceRef && (
            <RefThumb sourceRef={props.sourceRef} hosts={props.hosts} />
          )
        )}
        <div className='min-w-0 flex-1 text-sm'>
          <p className='font-medium'>{t('Editing this image')}</p>
          <p className='text-muted-foreground flex items-center gap-1.5 text-xs'>
            {busy ? (
              <>
                <Spinner className='size-3' aria-hidden='true' />
                {t('Uploading...')}
              </>
            ) : (
              t('Your prompt is the instruction.')
            )}
          </p>
        </div>
        <Button
          type='button'
          variant='ghost'
          size='icon-sm'
          disabled={props.disabled}
          aria-label={t('Remove source image')}
          onClick={props.onClear}
        >
          <X aria-hidden='true' />
        </Button>
      </div>
    )
  }

  return (
    <div className='space-y-1.5'>
      <button
        {...{ [COMPOSER_FIELD_ATTR]: 'sourceRef' }}
        type='button'
        disabled={props.disabled}
        className={cn(
          'text-muted-foreground hover:bg-foreground/5 focus-visible:ring-ring/50 flex w-full items-center gap-2 rounded-lg border border-dashed px-3 py-2 text-left text-sm transition-colors outline-none focus-visible:ring-3 disabled:cursor-not-allowed disabled:opacity-50',
          dragging && 'bg-foreground/5 border-ring'
        )}
        onClick={() => input.current?.click()}
        onDragOver={(e) => {
          e.preventDefault()
          setDragging(true)
        }}
        onDragLeave={() => setDragging(false)}
        onDrop={(e) => {
          e.preventDefault()
          setDragging(false)
          const file = e.dataTransfer.files[0]
          if (file) props.onFile(file)
        }}
      >
        <ImagePlus className='size-4 shrink-0' aria-hidden='true' />
        <span>{t('Add a source image to edit (optional)')}</span>
      </button>
      <input
        ref={input}
        type='file'
        accept={IMAGE_UPLOAD_MIMES.join(',')}
        className='sr-only'
        tabIndex={-1}
        aria-hidden='true'
        onChange={(e) => {
          const file = e.target.files?.[0]
          e.target.value = ''
          if (file) props.onFile(file)
        }}
      />
      {errorText && (
        <p role='alert' className='text-destructive text-xs'>
          {errorText}
        </p>
      )}
    </div>
  )
}
