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
import type { ReactNode } from 'react'
import { useTranslation } from 'react-i18next'

import { CopyButton } from '@/components/copy-button'
import { Button } from '@/components/ui/button'
import { toIntlLocale } from '@/i18n/languages'
import { formatQuotaWithCurrency } from '@/lib/currency'

import { linkedSources } from '../../lib/image-detail'
import { formatImageSize, ratioLabel } from '../../lib/images'
import type { GeneratedImage } from '../../types'

function Row(props: { label: string; children: ReactNode }) {
  return (
    <div className='flex items-start justify-between gap-4 py-2 text-sm first:pt-0 last:pb-0'>
      <dt className='text-muted-foreground shrink-0'>{props.label}</dt>
      <dd className='flex min-w-0 flex-wrap justify-end gap-x-1.5 text-end [overflow-wrap:anywhere]'>
        {props.children}
      </dd>
    </div>
  )
}

/**
 * The right-hand column of the image popup: the prompt (plain text, with a copy button) and the
 * details. The cost is only shown for the viewer's own images and is a dash when unknown, never
 * 0. "Linked from" lists every source image; the ones in the loaded list can be opened.
 */
export function DetailInfo(props: {
  image: GeneratedImage
  own: boolean
  /** The list the popup walks: decides which sources can be opened. */
  images: readonly GeneratedImage[]
  onNavigate: (id: string) => void
}) {
  const { t, i18n } = useTranslation()
  const image = props.image
  const sources = linkedSources(image, props.images)
  const created = new Intl.DateTimeFormat(
    toIntlLocale(i18n.resolvedLanguage || i18n.language),
    { dateStyle: 'medium', timeStyle: 'short' }
  ).format(new Date(image.createdAt))

  return (
    <div className='min-w-0 space-y-5'>
      {image.prompt && (
        <section aria-labelledby='image-detail-prompt' className='space-y-2'>
          <h3 id='image-detail-prompt' className='text-sm font-medium'>
            {t('Prompt')}
          </h3>
          <p
            tabIndex={0}
            role='region'
            aria-label={t('Full prompt')}
            className='focus-visible:ring-ring max-h-60 overflow-y-auto rounded-md text-sm leading-6 [overflow-wrap:anywhere] whitespace-pre-wrap focus-visible:ring-2 focus-visible:outline-none'
          >
            {image.prompt}
          </p>
          <CopyButton
            value={image.prompt}
            variant='outline'
            size='sm'
            aria-label={t('Copy prompt')}
          >
            {t('Copy prompt')}
          </CopyButton>
        </section>
      )}

      <section aria-labelledby='image-detail-info' className='space-y-2'>
        <h3 id='image-detail-info' className='text-sm font-medium'>
          {t('Details')}
        </h3>
        <dl className='divide-border divide-y'>
          {image.model && (
            <Row label={t('Model')}>
              <span className='font-mono text-xs'>{image.model}</span>
            </Row>
          )}
          <Row label={t('Size')}>
            <span className='tabular-nums'>
              {formatImageSize(image.width, image.height)} ·{' '}
              {ratioLabel(image.width, image.height)}
            </span>
          </Row>
          {image.quality && (
            <Row label={t('Quality')}>
              <span>{image.quality}</span>
            </Row>
          )}
          <Row label={t('Format')}>
            <span className='uppercase'>{image.format}</span>
          </Row>
          <Row label={t('Created')}>
            <time dateTime={image.createdAt}>{created}</time>
          </Row>
          {props.own && (
            <Row label={t('Cost')}>
              <span>
                {image.quota === null
                  ? '—'
                  : formatQuotaWithCurrency(image.quota)}
              </span>
            </Row>
          )}
          {sources.items.length > 0 && (
            <Row label={t('Linked from')}>
              <span className='flex flex-wrap justify-end gap-1'>
                {sources.items.map((source, index) =>
                  source.loaded ? (
                    <Button
                      key={source.id}
                      variant='link'
                      size='xs'
                      className='h-auto p-0'
                      onClick={() => props.onNavigate(source.id)}
                    >
                      {t('Image {{index}} →', { index: index + 1 })}
                    </Button>
                  ) : (
                    <span key={source.id} className='text-muted-foreground'>
                      {t('Image not in this view')}
                    </span>
                  )
                )}
                {sources.hidden > 0 && (
                  <span className='text-muted-foreground'>
                    {t('+{{count}} more', { count: sources.hidden })}
                  </span>
                )}
              </span>
            </Row>
          )}
        </dl>
      </section>
    </div>
  )
}
