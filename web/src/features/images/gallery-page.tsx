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
import { ArrowRight } from 'lucide-react'
import { useCallback, useMemo, useRef } from 'react'
import { useTranslation } from 'react-i18next'
import { toast } from 'sonner'

import { Button } from '@/components/ui/button'
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@/components/ui/tabs'
import { handleServerError } from '@/lib/handle-server-error'

import { ImageDetailDialog } from './components/detail/image-detail-dialog'
import { DeleteImagesDialog } from './components/gallery/delete-images-dialog'
import { GalleryResults } from './components/gallery/gallery-results'
import { GalleryToolbar } from './components/gallery/gallery-toolbar'
import { GalleryWelcome } from './components/gallery/gallery-welcome'
import { SelectionBar } from './components/gallery/selection-bar'
import { ImagesFrame } from './components/images-frame'
import { useGalleryDelete } from './hooks/use-gallery-delete'
import { useGalleryQuery } from './hooks/use-gallery-query'
import { useGallerySelection } from './hooks/use-gallery-selection'
import { useImageConfig } from './hooks/use-image-config'
import { useImageLibrary } from './hooks/use-image-library'
import { useToggleFavorite } from './hooks/use-image-mutations'
import { useImagesAccess } from './hooks/use-images-access'
import {
  clearImageFilters,
  galleryLibraryQuery,
  nextFocusId,
  withoutUploads,
} from './lib/image-gallery'
import type { GallerySearch } from './lib/search'
import type { GeneratedImage, ImageScope } from './types'

const NO_HOSTS: readonly string[] = []

/**
 * `/images/gallery`: Showcase | My images. The showcase is public (template images); My images
 * belongs to the signed-in viewer and is never requested for a visitor. The URL holds the tab,
 * the filters and the open image (`?image=`), and nothing else: a prompt never enters it.
 */
export function ImagesGalleryPage(props: { search: GallerySearch }) {
  const { t } = useTranslation()
  const { access, signedIn } = useImagesAccess()
  const { config } = useImageConfig()
  const gallery = useGalleryQuery(props.search)
  const query = gallery.query
  const mine = query.scope === 'mine'
  const hosts = config?.showcaseHosts ?? NO_HOSTS
  const models = useMemo(
    () => config?.models.map((m) => m.model) ?? [],
    [config]
  )

  const library = useImageLibrary(galleryLibraryQuery(query), !mine || signedIn)
  const images = useMemo(
    () => (mine ? withoutUploads(library.images) : library.images),
    [mine, library.images]
  )
  const readOnly = !mine || !signedIn

  const selection = useGallerySelection(images)
  const resetSelection = selection.reset
  const favorite = useToggleFavorite()
  const resultsRef = useRef<HTMLElement>(null)

  const { showImage, closeImage } = gallery
  const afterDelete = useCallback(
    (gone: ReadonlySet<string>) => {
      resetSelection()
      const next = nextFocusId(
        images.map((img) => img.id),
        gone
      )
      if (query.image && gone.has(query.image)) {
        if (next) showImage(next)
        else closeImage()
        return
      }
      requestAnimationFrame(() => {
        const target = next
          ? document.querySelector<HTMLElement>(
              `[data-image-trigger="${next}"]`
            )
          : null
        ;(target ?? resultsRef.current)?.focus()
      })
    },
    [images, query.image, resetSelection, showImage, closeImage]
  )
  const remove = useGalleryDelete(afterDelete)

  const handledMissing = useRef<string | null>(null)
  const onNotFound = useCallback(() => {
    if (handledMissing.current === query.image) return
    handledMissing.current = query.image
    toast.error(t('Image not found or no longer available'))
    closeImage()
  }, [query.image, closeImage, t])

  const toggleFavorite = (image: GeneratedImage) =>
    favorite.mutate(
      { id: image.id, favorite: !image.favorite },
      {
        onError: (error) =>
          handleServerError(error, t("Couldn't update favorite")),
      }
    )

  const changeTab = (scope: ImageScope) => {
    selection.reset()
    gallery.update({ scope, image: null })
  }

  let state: 'signed_out' | 'loading' | 'error' | 'ready' = 'ready'
  if (mine && !signedIn) state = access === 'loading' ? 'loading' : 'signed_out'
  else if (library.isLoading) state = 'loading'
  else if (library.isError && images.length === 0) state = 'error'

  return (
    <ImagesFrame>
      <div className='space-y-6'>
        <header className='flex flex-wrap items-center justify-between gap-3'>
          <div className='space-y-1'>
            <h1 className='text-2xl font-semibold tracking-tight'>
              {t('Gallery')}
            </h1>
            <p className='text-muted-foreground text-sm'>
              {mine
                ? t(
                    'Everything you have made. Open a picture to edit it on the canvas or reuse its prompt.'
                  )
                : t(
                    'A few pictures to start from. Open one to see its prompt or edit it on the canvas.'
                  )}
            </p>
          </div>
          <Button
            variant='outline'
            className='shrink-0'
            render={<Link to='/images' />}
          >
            {t('Create on canvas')}
            <ArrowRight data-icon='inline-end' aria-hidden='true' />
          </Button>
        </header>

        <Tabs
          value={query.scope}
          onValueChange={(value) =>
            changeTab(value === 'mine' ? 'mine' : 'showcase')
          }
        >
          <TabsList aria-label={t('Gallery')}>
            <TabsTrigger value='showcase'>{t('Showcase')}</TabsTrigger>
            <TabsTrigger value='mine'>{t('My images')}</TabsTrigger>
          </TabsList>

          {(!mine || signedIn) && (
            <GalleryToolbar
              query={query}
              models={models}
              onChange={gallery.update}
              onClear={() => gallery.update(clearImageFilters(query))}
              selecting={selection.selecting}
              canSelect={images.length > 0 && !readOnly}
              onToggleSelecting={selection.toggleSelecting}
            />
          )}

          <TabsContent value={query.scope} className='space-y-4'>
            <GalleryWelcome
              active={!mine}
              access={access}
              config={config}
              sampleId={mine ? null : (images[0]?.id ?? null)}
              onTrySample={gallery.openImage}
            />
            <section
              ref={resultsRef}
              tabIndex={-1}
              aria-label={t('Image gallery')}
              className='outline-none'
            >
              <GalleryResults
                query={query}
                images={images}
                hosts={hosts}
                state={state}
                total={mine ? null : library.total}
                hasNextPage={library.hasNextPage}
                isFetchingNextPage={library.isFetchingNextPage}
                readOnly={readOnly}
                selecting={selection.selecting}
                selected={selection.selected}
                onOpen={gallery.openImage}
                onToggleSelect={selection.toggle}
                onToggleFavorite={toggleFavorite}
                onLoadMore={() => void library.fetchNextPage()}
                onRetry={() => void library.refetch()}
                onClearFilters={() => gallery.update(clearImageFilters(query))}
              />
            </section>
            {selection.selecting && (
              <SelectionBar
                count={selection.selected.size}
                loadedCount={images.length}
                onSelectAll={selection.selectAll}
                onDelete={() => remove.request([...selection.selected])}
                onCancel={selection.reset}
              />
            )}
          </TabsContent>
        </Tabs>
      </div>

      <ImageDetailDialog
        imageId={query.image}
        images={images}
        hosts={hosts}
        signedIn={signedIn}
        resolving={access === 'loading'}
        keyboard={remove.ids === null}
        onClose={gallery.closeImage}
        onNavigate={gallery.showImage}
        onNotFound={onNotFound}
        onToggleFavorite={toggleFavorite}
        onRequestDelete={(image) => remove.request([image.id])}
      />
      <DeleteImagesDialog
        ids={remove.ids}
        pending={remove.pending}
        onConfirm={remove.confirm}
        onCancel={remove.cancel}
      />
    </ImagesFrame>
  )
}
