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
import { Plus, Search, X } from 'lucide-react'
import { useMemo, useState } from 'react'
import { useTranslation } from 'react-i18next'
import { toast } from 'sonner'

import { ConfirmDialog } from '@/components/confirm-dialog'
import { EmptyState } from '@/components/empty-state'
import { ErrorState } from '@/components/error-state'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import {
  Sheet,
  SheetContent,
  SheetDescription,
  SheetHeader,
  SheetTitle,
} from '@/components/ui/sheet'
import { Skeleton } from '@/components/ui/skeleton'
import { Spinner } from '@/components/ui/spinner'
import { useDebounce } from '@/hooks/use-debounce'

import {
  CANVAS_SEARCH_DEBOUNCE_MS,
  IMAGE_CANVASES_MAX,
} from '../../../constants'
import {
  useCanvasHistory,
  useCanvasMutations,
} from '../../../hooks/use-canvases'
import { useImagesByRefs } from '../../../hooks/use-image-library'
import { imageErrorCode } from '../../../lib/errors'
import {
  canvasDisplayName,
  canvasLimitState,
  type CanvasSummary,
} from '../../../lib/image-canvases'
import { HistoryRow } from './history-row'

export type CanvasHistorySheetProps = {
  open: boolean
  onOpenChange: (open: boolean) => void
  /** The canvas the page shows. */
  activeId: string | null
  /** `ImageStudioConfig.showcaseHosts`, for the cover images. */
  hosts: readonly string[]
  /** Another switch (open, clear) is running. */
  busy: boolean
  /** Changes when a canvas was opened; focus then goes to the canvas, not back to the trigger. */
  focusTick: number
  onOpenCanvas: (id: string) => void
  onNewCanvas: () => void
}

/**
 * History: every canvas of the viewer in a modal panel that slides in from the right (full screen
 * below 640px). Focus is trapped while it is open; Escape closes it and puts focus back where it
 * was. Opening a canvas closes the panel and sends focus to the canvas instead.
 */
export function CanvasHistorySheet(props: CanvasHistorySheetProps) {
  const { t } = useTranslation()
  // The focus tick when the panel opened: if it moved, a canvas was opened and focus goes there.
  const [seenOpen, setSeenOpen] = useState(props.open)
  const [tickAtOpen, setTickAtOpen] = useState(props.focusTick)
  if (props.open !== seenOpen) {
    setSeenOpen(props.open)
    if (props.open) setTickAtOpen(props.focusTick)
  }

  return (
    <Sheet open={props.open} onOpenChange={props.onOpenChange}>
      <SheetContent
        showCloseButton={false}
        aria-label={t('Canvas history')}
        className='w-full gap-0 p-0 sm:w-[440px] sm:max-w-[440px]'
        finalFocus={() => props.focusTick === tickAtOpen}
      >
        <HistoryBody {...props} />
      </SheetContent>
    </Sheet>
  )
}

function HistorySkeleton() {
  const { t } = useTranslation()
  return (
    <div
      role='status'
      aria-busy='true'
      aria-label={t('Loading your canvases...')}
      className='space-y-2'
    >
      {[0, 1, 2, 3].map((n) => (
        <Skeleton key={n} className='h-[72px] w-full rounded-lg' />
      ))}
    </div>
  )
}

function HistoryBody(props: CanvasHistorySheetProps) {
  const { t } = useTranslation()
  const [search, setSearch] = useState('')
  const [announcement, setAnnouncement] = useState('')
  const [removing, setRemoving] = useState<CanvasSummary | null>(null)
  const debounced = useDebounce(search, CANVAS_SEARCH_DEBOUNCE_MS)
  const query = useCanvasHistory(debounced, true)
  const { rename, remove } = useCanvasMutations()
  const { mutateAsync: renameAsync } = rename
  const { mutateAsync: removeAsync, isPending: deleting } = remove

  const items = useMemo(() => {
    const seen = new Set<string>()
    const out: CanvasSummary[] = []
    for (const page of query.data?.pages ?? []) {
      for (const item of page.items) {
        if (seen.has(item.id)) continue
        seen.add(item.id)
        out.push(item)
      }
    }
    return out
  }, [query.data])
  const total = query.data?.pages[0]?.total ?? null

  const coverRefs = useMemo(
    () => [
      ...new Set(
        items.flatMap((item) => (item.coverImageId ? [item.coverImageId] : []))
      ),
    ],
    [items]
  )
  const covers = useImagesByRefs(coverRefs)
  const coverById = useMemo(
    () => new Map((covers.data ?? []).map((image) => [image.id, image])),
    [covers.data]
  )

  const limit = canvasLimitState(total ?? 0)
  const searching = debounced.trim() !== ''
  const onlyOne = total === 1 && !searching
  const removingName = removing
    ? canvasDisplayName(removing.name, t('Untitled canvas'))
    : ''
  const removingCurrent = removing !== null && removing.id === props.activeId

  const confirmDelete = async () => {
    const target = removing
    if (!target) return
    try {
      await removeAsync(target.id)
      setAnnouncement(t('Deleted "{{name}}".', { name: removingName }))
      toast.success(
        target.id === props.activeId
          ? t('Canvas deleted. Another canvas is open now.')
          : t('Canvas deleted')
      )
    } catch (error) {
      if (imageErrorCode(error) === 'IMAGE_NOT_FOUND') {
        toast.error(t('That canvas no longer exists.'))
        void query.refetch()
      } else {
        toast.error(t("Couldn't delete the canvas."))
      }
    } finally {
      setRemoving(null)
    }
  }

  let list = null
  if (query.isLoading) {
    list = <HistorySkeleton />
  } else if (query.isError && items.length === 0) {
    list = (
      <ErrorState
        className='min-h-0 py-8'
        title={t("Couldn't load your canvases.")}
        onRetry={() => void query.refetch()}
      />
    )
  } else if (items.length === 0) {
    list = (
      <EmptyState
        icon={Search}
        className='min-h-0 py-8'
        title={t('No canvases found')}
        description={t('Try a different name.')}
      />
    )
  } else {
    list = (
      <ul aria-label={t('Canvases')} className='space-y-2'>
        {items.map((item) => (
          <HistoryRow
            key={item.id}
            canvas={item}
            current={item.id === props.activeId}
            cover={
              item.coverImageId ? coverById.get(item.coverImageId) : undefined
            }
            hosts={props.hosts}
            busy={props.busy}
            onOpen={props.onOpenCanvas}
            onDelete={setRemoving}
            onRename={async (id, name, version) => {
              await renameAsync({ id, name, version })
            }}
            onAnnounce={setAnnouncement}
          />
        ))}
      </ul>
    )
  }

  return (
    <>
      <SheetHeader className='gap-1 border-b p-4 pe-14'>
        <SheetTitle>{t('Canvas history')}</SheetTitle>
        <SheetDescription>
          {total === null
            ? t('Every canvas you have started.')
            : t('{{count}} of {{max}} canvases', {
                count: total,
                max: IMAGE_CANVASES_MAX,
              })}
        </SheetDescription>
        <Button
          type='button'
          variant='ghost'
          size='icon-sm'
          className='absolute top-3 right-3'
          aria-label={t('Close')}
          onClick={() => props.onOpenChange(false)}
        >
          <X aria-hidden='true' />
        </Button>
      </SheetHeader>

      <div className='space-y-3 border-b p-4'>
        <div className='flex items-center gap-2'>
          <div className='relative min-w-0 flex-1'>
            <Search
              aria-hidden='true'
              className='text-muted-foreground pointer-events-none absolute start-2.5 top-1/2 size-4 -translate-y-1/2'
            />
            <Input
              type='search'
              value={search}
              aria-label={t('Search canvases by name')}
              placeholder={t('Search canvases')}
              autoComplete='off'
              className='ps-8'
              onChange={(e) => setSearch(e.target.value)}
            />
          </div>
          <Button
            type='button'
            size='sm'
            disabled={props.busy || limit === 'full'}
            onClick={props.onNewCanvas}
          >
            <Plus aria-hidden='true' />
            {t('New canvas')}
          </Button>
        </div>
        {limit !== 'ok' && (
          <p role='note' className='text-warning text-xs'>
            {limit === 'full'
              ? t(
                  'You have reached the limit of {{count}} canvases. Delete one to start a new one.',
                  { count: IMAGE_CANVASES_MAX }
                )
              : t(
                  'You are close to the limit of {{count}} canvases. Delete some you no longer need.',
                  { count: IMAGE_CANVASES_MAX }
                )}
          </p>
        )}
        {onlyOne && (
          <p className='text-muted-foreground text-xs'>
            {t(
              'This is your only canvas. New canvas starts another one and keeps this one here.'
            )}
          </p>
        )}
      </div>

      <div className='min-h-0 flex-1 space-y-3 overflow-y-auto p-4'>
        {list}
        {query.isError && items.length > 0 && (
          <p role='alert' className='text-destructive text-sm'>
            {t("Couldn't load more canvases.")}{' '}
            <Button
              type='button'
              variant='link'
              size='sm'
              className='h-auto p-0'
              onClick={() => void query.fetchNextPage()}
            >
              {t('Retry')}
            </Button>
          </p>
        )}
        {query.hasNextPage && !query.isError && (
          <Button
            type='button'
            variant='outline'
            className='w-full'
            disabled={query.isFetchingNextPage}
            onClick={() => void query.fetchNextPage()}
          >
            {query.isFetchingNextPage && <Spinner aria-hidden='true' />}
            {t('Load more')}
          </Button>
        )}
      </div>

      <p role='status' className='sr-only'>
        {announcement}
      </p>
      <ConfirmDialog
        open={removing !== null}
        onOpenChange={(open) => {
          if (!open && !deleting) setRemoving(null)
        }}
        destructive
        isLoading={deleting}
        title={t('Delete "{{name}}"?', { name: removingName })}
        desc={
          removingCurrent
            ? t(
                'The canvas is removed from History and your most recent other canvas opens. Your images are not deleted.'
              )
            : t(
                'The canvas is removed from History. Your images are not deleted.'
              )
        }
        confirmText={t('Delete')}
        handleConfirm={() => void confirmDelete()}
      />
    </>
  )
}
