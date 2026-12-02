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
import { ImageOff } from 'lucide-react'
import { useRef, useState } from 'react'
import { useTranslation } from 'react-i18next'

import { Skeleton } from '@/components/ui/skeleton'
import { useInView } from '@/features/home/hooks/use-in-view'
import { cn } from '@/lib/utils'

import { usePrivateImage } from '../../hooks/use-private-image'
import { classifyImageSrc } from '../../lib/image-url'

export type SafeImageProps = {
  /** `GeneratedImage.thumbUrl` or `.url`. Shown only if `classifyImageSrc` allows it. */
  src: string
  /** `ImageStudioConfig.showcaseHosts`. */
  hosts: readonly string[]
  alt: string
  /** Intrinsic pixel size, so the browser reserves the space (no layout shift). */
  width: number
  height: number
  /** `cover` crops to the parent box (cards); `contain` shows the whole image (detail). */
  fit?: 'cover' | 'contain'
  /** `eager` skips the scroll-into-view wait (the open detail image). */
  loading?: 'lazy' | 'eager'
  className?: string
}

/**
 * The only place the image pages render an image. It fills its parent (which must be `relative`
 * and have a fixed aspect ratio or size) and handles three kinds of address:
 * - showcase files and allow-listed https hosts: a plain `<img>`;
 * - our own private files (`/api/images/{id}/file|thumb`): fetched as a blob through the shared
 *   client (an `<img>` cannot send the Bearer token), only once the image is near the viewport,
 *   with a cap on simultaneous requests; the object URL is revoked on unmount;
 * - anything else: no request at all, an "Image unavailable" placeholder instead.
 */
export function SafeImage(props: SafeImageProps) {
  // Keyed by `src` so the loaded / failed state never leaks from one image to the next.
  return <SafeImageInner key={props.src} {...props} />
}

function Unavailable(props: { alt: string }) {
  const { t } = useTranslation()
  return (
    <div
      role='img'
      aria-label={`${t('Image unavailable')}: ${props.alt}`}
      className='bg-muted text-muted-foreground absolute inset-0 flex flex-col items-center justify-center gap-2'
    >
      <ImageOff aria-hidden='true' className='size-6' />
      <span className='text-xs'>{t('Image unavailable')}</span>
    </div>
  )
}

function ImageElement(props: SafeImageProps & { resolvedSrc: string }) {
  const [state, setState] = useState<'loading' | 'loaded' | 'failed'>('loading')
  if (state === 'failed') return <Unavailable alt={props.alt} />
  return (
    <>
      {state === 'loading' && (
        <Skeleton
          aria-hidden='true'
          className='absolute inset-0 rounded-none'
        />
      )}
      <img
        src={props.resolvedSrc}
        alt={props.alt}
        width={props.width}
        height={props.height}
        loading={props.loading ?? 'lazy'}
        decoding='async'
        referrerPolicy='no-referrer'
        draggable={false}
        onLoad={() => setState('loaded')}
        onError={() => setState('failed')}
        className={cn(
          'absolute inset-0 h-full w-full motion-safe:transition-opacity motion-safe:duration-200',
          props.fit === 'contain' ? 'object-contain' : 'object-cover',
          state === 'loaded' ? 'opacity-100' : 'opacity-0',
          props.className
        )}
      />
    </>
  )
}

function PrivateImage(props: SafeImageProps) {
  const ref = useRef<HTMLDivElement>(null)
  const nearViewport = useInView(ref, { rootMargin: '200px' })
  const ready = props.loading === 'eager' || nearViewport
  const image = usePrivateImage(props.src, ready)
  return (
    <div ref={ref} className='absolute inset-0'>
      {image.isFailed && <Unavailable alt={props.alt} />}
      {!image.isFailed && image.src && (
        <ImageElement {...props} resolvedSrc={image.src} />
      )}
      {!image.isFailed && !image.src && (
        <Skeleton
          aria-hidden='true'
          className='absolute inset-0 rounded-none'
        />
      )}
    </div>
  )
}

function SafeImageInner(props: SafeImageProps) {
  const kind = classifyImageSrc(props.src, props.hosts)
  if (kind === 'blocked') return <Unavailable alt={props.alt} />
  if (kind === 'private') return <PrivateImage {...props} />
  return <ImageElement {...props} resolvedSrc={props.src} />
}
