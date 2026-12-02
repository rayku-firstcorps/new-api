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
import { Link, useRouterState } from '@tanstack/react-router'
import { ImageIcon, LogIn } from 'lucide-react'
import { useTranslation } from 'react-i18next'

import { EmptyState } from '@/components/empty-state'
import { ErrorState } from '@/components/error-state'
import { Button } from '@/components/ui/button'
import { Skeleton } from '@/components/ui/skeleton'

import { activeImageFilterCount } from '../../lib/image-gallery'
import type { GeneratedImage, ImageQuery } from '../../types'
import { ImageCard } from './image-card'

const SKELETON_CARDS = ['a', 'b', 'c', 'd', 'e', 'f', 'g', 'h', 'i', 'j']

export type GalleryResultsProps = {
  query: ImageQuery
  images: readonly GeneratedImage[]
  hosts: readonly string[]
  /** `signed_out`: My images without a session (no request was made). */
  state: 'signed_out' | 'loading' | 'error' | 'ready'
  total: number | null
  hasNextPage: boolean
  isFetchingNextPage: boolean
  /** Showcase cards, and every card for a visitor: no favourite, no selection. */
  readOnly: boolean
  selecting: boolean
  selected: ReadonlySet<string>
  onOpen: (id: string) => void
  onToggleSelect: (id: string) => void
  onToggleFavorite: (image: GeneratedImage) => void
  onLoadMore: () => void
  onRetry: () => void
  onClearFilters: () => void
}

/**
 * The gallery's body: one state at a time (sign-in prompt, loading, error, empty, no match) or
 * the grid of cards with its "Load more" footer.
 */
export function GalleryResults(props: GalleryResultsProps) {
  const { t } = useTranslation()
  const href = useRouterState({ select: (s) => s.location.href })

  if (props.state === 'signed_out') {
    return (
      <EmptyState
        icon={LogIn}
        title={t('Sign in to see your images')}
        description={t(
          'Your generated and edited images are saved to your account.'
        )}
        action={
          <Button
            size='sm'
            render={<Link to='/sign-in' search={{ redirect: href }} />}
          >
            {t('Sign in')}
          </Button>
        }
      />
    )
  }

  if (props.state === 'loading') {
    return (
      <ul
        aria-busy='true'
        aria-label={t('Loading images')}
        className='grid grid-cols-2 gap-3 md:grid-cols-3 lg:grid-cols-4 xl:grid-cols-5'
      >
        {SKELETON_CARDS.map((id) => (
          <li key={id}>
            <Skeleton className='aspect-[4/5] w-full rounded-xl' />
          </li>
        ))}
      </ul>
    )
  }

  if (props.state === 'error') {
    return (
      <ErrorState
        title={t("Couldn't load the gallery")}
        onRetry={props.onRetry}
      />
    )
  }

  if (props.images.length === 0) {
    if (activeImageFilterCount(props.query) > 0) {
      return (
        <EmptyState
          icon={ImageIcon}
          title={t('No images match these filters')}
          action={
            <Button variant='outline' size='sm' onClick={props.onClearFilters}>
              {t('Clear filters')}
            </Button>
          }
        />
      )
    }
    if (props.query.scope === 'showcase') {
      return (
        <EmptyState
          icon={ImageIcon}
          title={t('No showcase images yet')}
          description={t(
            'Check back soon, or write a prompt to make your own.'
          )}
        />
      )
    }
    return (
      <EmptyState
        icon={ImageIcon}
        title={t('No images yet')}
        description={t(
          'Write a prompt on the canvas page to make your first one.'
        )}
        action={
          <Button size='sm' render={<Link to='/images' />}>
            {t('Write a prompt')}
          </Button>
        }
      />
    )
  }

  return (
    <div className='space-y-4'>
      <ul className='grid grid-cols-2 gap-3 md:grid-cols-3 lg:grid-cols-4 xl:grid-cols-5'>
        {props.images.map((image) => (
          <ImageCard
            key={image.id}
            image={image}
            hosts={props.hosts}
            readOnly={props.readOnly}
            selecting={props.selecting}
            selected={props.selected.has(image.id)}
            onOpen={props.onOpen}
            onToggleSelect={props.onToggleSelect}
            onToggleFavorite={props.onToggleFavorite}
          />
        ))}
      </ul>
      <div className='flex flex-col items-center gap-2'>
        <p className='text-muted-foreground text-sm' aria-live='polite'>
          {props.total === null
            ? t('Showing {{count}}', { count: props.images.length })
            : t('Showing {{count}} of {{total}}', {
                count: props.images.length,
                total: props.total,
              })}
        </p>
        {props.hasNextPage && (
          <Button
            variant='outline'
            disabled={props.isFetchingNextPage}
            onClick={props.onLoadMore}
          >
            {props.isFetchingNextPage ? t('Loading…') : t('Load more')}
          </Button>
        )}
      </div>
    </div>
  )
}
