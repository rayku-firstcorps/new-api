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
import { X } from 'lucide-react'
import { useTranslation } from 'react-i18next'

import { Button } from '@/components/ui/button'
import { Card, CardContent } from '@/components/ui/card'

import { useDetailImage } from '../../hooks/use-detail-image'
import type { NextStepAction } from '../../hooks/use-next-step'
import type { GeneratedImage } from '../../types'

export type NextStepCardProps = {
  /** The first finished picture. */
  imageRef: string
  signedIn: boolean
  onEditOnCanvas: (image: GeneratedImage) => void
  /** Called with the chosen action, or without one when the card is closed. */
  onFinish: (action?: NextStepAction) => void
}

/**
 * Shown once, in the result area, after the first picture: keep editing it on the canvas, go back
 * to the gallery, or get an API key. Closing the card or picking any action ends it for good.
 */
export function NextStepCard(props: NextStepCardProps) {
  const { t } = useTranslation()
  const detail = useDetailImage({
    imageId: props.imageRef,
    images: [],
    signedIn: props.signedIn,
    resolving: false,
  })
  const image = detail.image

  return (
    <section aria-labelledby='images-next-step-title'>
      <Card size='sm'>
        <CardContent className='space-y-3'>
          <div className='flex items-start justify-between gap-2'>
            <div className='space-y-1'>
              <h2
                id='images-next-step-title'
                className='text-sm font-medium'
              >
                {t('Your first image is ready')}
              </h2>
              <p className='text-muted-foreground text-sm'>
                {t('What would you like to do next?')}
              </p>
            </div>
            <Button
              variant='ghost'
              size='icon-sm'
              aria-label={t('Close')}
              onClick={() => props.onFinish()}
            >
              <X aria-hidden='true' />
            </Button>
          </div>
          <div className='flex flex-wrap gap-2'>
            <Button
              size='sm'
              disabled={image === null}
              onClick={() => {
                if (!image) return
                props.onEditOnCanvas(image)
                props.onFinish('canvas')
              }}
            >
              {t('Edit on canvas')}
            </Button>
            <Button
              size='sm'
              variant='outline'
              render={
                <Link
                  to='/images/gallery'
                  search={{ tab: 'mine' }}
                  onClick={() => props.onFinish('gallery')}
                />
              }
            >
              {t('Back to the gallery')}
            </Button>
            <Button
              size='sm'
              variant='outline'
              render={<Link to='/keys' onClick={() => props.onFinish('keys')} />}
            >
              {t('Get an API key')}
            </Button>
          </div>
        </CardContent>
      </Card>
    </section>
  )
}
