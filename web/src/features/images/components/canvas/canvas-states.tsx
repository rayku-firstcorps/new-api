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
import { Workflow } from 'lucide-react'
import { useTranslation } from 'react-i18next'

import { EmptyState } from '@/components/empty-state'
import { ErrorState } from '@/components/error-state'
import { Button } from '@/components/ui/button'
import { Skeleton } from '@/components/ui/skeleton'

/** Placeholder with the viewport's size while the first list loads. */
export function CanvasSkeleton() {
  const { t } = useTranslation()
  return (
    <div
      role='status'
      aria-busy='true'
      aria-label={t('Loading the canvas...')}
      className='relative flex-1 overflow-hidden'
    >
      <div aria-hidden='true' className='absolute inset-0 p-6'>
        <div className='flex flex-wrap gap-x-24 gap-y-5'>
          {[0, 1, 2, 3, 4, 5].map((n) => (
            <Skeleton key={n} className='h-[104px] w-[260px] rounded-xl' />
          ))}
        </div>
      </div>
    </div>
  )
}

export function CanvasError(props: { onRetry: () => void }) {
  const { t } = useTranslation()
  return (
    <div className='flex flex-1 items-center justify-center'>
      <ErrorState
        className='min-h-0 py-6'
        title={t("Couldn't load your canvas.")}
        onRetry={props.onRetry}
      />
    </div>
  )
}

/**
 * The compact empty canvas (a short strip, not the working height): what to do next and a link to
 * the gallery. A signed-out visitor is asked to sign in instead.
 */
export function CanvasEmpty(props: { signedIn: boolean }) {
  const { t } = useTranslation()
  return (
    <EmptyState
      icon={Workflow}
      title={
        props.signedIn
          ? t('Your canvas is empty')
          : t('Sign in to use the canvas')
      }
      description={
        props.signedIn
          ? t(
              'Write a prompt to make your first image, or open the gallery, pick a picture and press Edit on canvas. Every image and edit you make lands here.'
            )
          : t(
              'Your images and their edits appear here as a tree. Sign in to make and link images.'
            )
      }
      action={
        <Button
          variant='outline'
          size='sm'
          render={<Link to='/images/gallery' />}
        >
          {t('Browse the gallery')}
        </Button>
      }
      className='min-h-[220px] flex-1 justify-center py-6'
    />
  )
}
