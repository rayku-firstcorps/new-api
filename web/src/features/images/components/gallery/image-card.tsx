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
import { Check, Pencil, Star } from 'lucide-react'
import { memo } from 'react'
import { useTranslation } from 'react-i18next'

import { Badge } from '@/components/ui/badge'
import { toIntlLocale } from '@/i18n/languages'
import { cn } from '@/lib/utils'

import {
  PROMPT_ALT_CHARS,
  PROMPT_LABEL_CHARS,
  promptSnippet,
} from '../../lib/image-gallery'
import { formatImageSize } from '../../lib/images'
import type { GeneratedImage } from '../../types'
import { SafeImage } from '../shared/safe-image'

export type ImageCardProps = {
  image: GeneratedImage
  hosts: readonly string[]
  /** Select mode: the picture toggles the selection instead of opening the popup. */
  selecting: boolean
  selected: boolean
  /** Showcase cards (and every card for a visitor): no favourite, no selection. */
  readOnly: boolean
  onOpen: (id: string) => void
  onToggleSelect: (id: string) => void
  onToggleFavorite: (image: GeneratedImage) => void
}

/**
 * One gallery card: the picture on top in a fixed square frame, the prompt underneath as plain
 * text (three lines at most) and a meta line. Cards are for looking; edit, reuse, download and
 * delete live in the popup. The prompt is a text node and only its first characters reach an
 * `aria-label` or `alt`; it never reaches a `title`, a style or a URL.
 */
export const ImageCard = memo(function ImageCard(props: ImageCardProps) {
  const { t, i18n } = useTranslation()
  const image = props.image
  const selecting = props.selecting && !props.readOnly
  const label = promptSnippet(image.prompt, PROMPT_LABEL_CHARS) || t('Image')
  const alt = promptSnippet(image.prompt, PROMPT_ALT_CHARS) || t('Image')
  const date = new Intl.DateTimeFormat(
    toIntlLocale(i18n.resolvedLanguage || i18n.language),
    { dateStyle: 'medium' }
  ).format(new Date(image.createdAt))

  return (
    <li>
      <article
        aria-label={t('Image: {{label}}', { label })}
        className={cn(
          'bg-card flex h-full flex-col overflow-hidden rounded-xl border',
          props.selected && 'border-primary ring-primary/40 ring-2'
        )}
      >
        <div className='bg-muted relative aspect-square'>
          <button
            type='button'
            data-image-trigger={image.id}
            aria-label={
              selecting
                ? t('Select image: {{label}}', { label })
                : t('Open image: {{label}}', { label })
            }
            aria-pressed={selecting ? props.selected : undefined}
            onClick={() =>
              selecting
                ? props.onToggleSelect(image.id)
                : props.onOpen(image.id)
            }
            className='focus-visible:ring-ring absolute inset-0 cursor-pointer focus-visible:ring-2 focus-visible:outline-none focus-visible:ring-inset'
          >
            <SafeImage
              src={image.thumbUrl}
              hosts={props.hosts}
              alt={alt}
              width={image.width}
              height={image.height}
              fit='cover'
            />
          </button>
          {selecting && (
            <span
              aria-hidden='true'
              className={cn(
                'pointer-events-none absolute start-2 top-2 grid size-6 place-items-center rounded-md border-2 backdrop-blur',
                props.selected
                  ? 'border-primary bg-primary text-primary-foreground'
                  : 'border-border bg-background/80'
              )}
            >
              {props.selected && <Check className='size-4' />}
            </span>
          )}
          {!props.readOnly && (
            <button
              type='button'
              aria-pressed={image.favorite}
              aria-label={t('Favorite')}
              onClick={() => props.onToggleFavorite(image)}
              className='bg-background/80 text-muted-foreground hover:text-foreground focus-visible:ring-ring absolute end-2 top-2 grid size-8 place-items-center rounded-full backdrop-blur focus-visible:ring-2 focus-visible:outline-none'
            >
              <Star
                aria-hidden='true'
                className={cn(
                  'size-4',
                  image.favorite && 'fill-current text-amber-500'
                )}
              />
            </button>
          )}
        </div>

        <div className='flex flex-1 flex-col gap-2 p-3'>
          {image.prompt && (
            <p className='line-clamp-3 text-sm leading-snug [overflow-wrap:anywhere]'>
              {image.prompt}
            </p>
          )}
          <div className='text-muted-foreground mt-auto flex flex-col gap-0.5 text-xs'>
            {image.model && <p className='truncate font-mono'>{image.model}</p>}
            <p className='flex flex-wrap items-center gap-x-1.5 gap-y-1'>
              <span className='tabular-nums'>
                {formatImageSize(image.width, image.height)}
              </span>
              <span aria-hidden='true'>·</span>
              <time dateTime={image.createdAt}>{date}</time>
              {image.kind === 'edit' && (
                <Badge variant='outline' className='gap-1'>
                  <Pencil aria-hidden='true' className='size-3' />
                  {t('Edited')}
                </Badge>
              )}
            </p>
          </div>
        </div>
      </article>
    </li>
  )
})
