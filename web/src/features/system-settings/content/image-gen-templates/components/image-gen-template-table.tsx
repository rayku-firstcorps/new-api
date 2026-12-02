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
import { Download, Eye, EyeOff, ImageOff, Plus, Upload } from 'lucide-react'
import { useRef, useState } from 'react'
import { useTranslation } from 'react-i18next'

import { ConfirmDialog } from '@/components/confirm-dialog'
import {
  StaticDataTable,
  StaticRowActions,
  type StaticDataTableColumn,
} from '@/components/data-table'
import { StatusBadge } from '@/components/status-badge'
import { Button } from '@/components/ui/button'
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu'
import { Input } from '@/components/ui/input'

import { useDeleteImageGenTemplate } from '../hooks/use-image-gen-template-mutations'
import { isSafeImageHref } from '../lib/validation'
import type { ImageGenTemplate } from '../types'

type Props = {
  items: ImageGenTemplate[]
  total: number
  page: number
  keyword: string
  onKeywordChange: (v: string) => void
  onSearch: () => void
  onPageChange: (p: number) => void
  onCreate: () => void
  onEdit: (t: ImageGenTemplate) => void
  onExportJson: () => void
  onExportExcel: () => void
  onImportFile: (file: File) => void
  exporting?: boolean
  importing?: boolean
  pageSize: number
}

function CoverThumb(props: { url: string; alt: string }) {
  const { t } = useTranslation()
  const [failed, setFailed] = useState(false)
  if (!isSafeImageHref(props.url) || failed) {
    return (
      <div
        className='bg-muted text-muted-foreground flex h-10 w-14 items-center justify-center rounded-md'
        title={t('Image unavailable')}
      >
        <ImageOff className='h-4 w-4' aria-hidden='true' />
        <span className='sr-only'>{t('Image unavailable')}</span>
      </div>
    )
  }
  return (
    <img
      src={props.url}
      alt={props.alt}
      loading='lazy'
      referrerPolicy='no-referrer'
      className='bg-muted h-10 w-14 rounded-md object-cover'
      onError={() => setFailed(true)}
    />
  )
}

function tagsDisplay(json: string): string {
  if (!json) return '-'
  try {
    const arr = JSON.parse(json) as string[]
    return arr.join(', ') || '-'
  } catch {
    return json
  }
}

/** "model · 1024×1536", leaving out whatever is not set. */
function mediaSummary(item: ImageGenTemplate): string {
  const size = item.width && item.height ? `${item.width}×${item.height}` : ''
  return [item.model, size].filter(Boolean).join(' · ')
}

export function ImageGenTemplateTable(props: Props) {
  const { t } = useTranslation()
  const del = useDeleteImageGenTemplate()
  const [deleteTarget, setDeleteTarget] = useState<ImageGenTemplate | null>(
    null
  )
  const fileInputRef = useRef<HTMLInputElement>(null)

  const totalPages = Math.ceil(props.total / props.pageSize)

  const handleDelete = async () => {
    if (!deleteTarget) return
    await del.mutateAsync(deleteTarget.id)
    setDeleteTarget(null)
  }

  const handleFileChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0]
    if (file) props.onImportFile(file)
    // 清空以便同一文件可重复选择
    e.target.value = ''
  }

  const columns: StaticDataTableColumn<ImageGenTemplate>[] = [
    {
      id: 'id',
      header: 'ID',
      className: 'w-10',
      cellClassName: 'text-muted-foreground text-xs',
      cell: (item) => item.id,
    },
    {
      id: 'cover',
      header: t('Cover'),
      className: 'w-20',
      cell: (item) => (
        <CoverThumb url={item.thumb_url || item.image_url} alt={item.title} />
      ),
    },
    {
      id: 'title',
      header: t('Title'),
      cell: (item) => (
        <>
          <div className='font-medium'>{item.title}</div>
          {item.description && (
            <div className='text-muted-foreground max-w-[260px] truncate text-xs'>
              {item.description}
            </div>
          )}
        </>
      ),
    },
    {
      id: 'media',
      header: t('Model'),
      cellClassName: 'text-muted-foreground text-xs',
      cell: (item) => mediaSummary(item) || '-',
    },
    {
      id: 'tags',
      header: t('Tags'),
      cellClassName: 'text-muted-foreground max-w-[180px] truncate text-xs',
      cell: (item) => tagsDisplay(item.tags),
    },
    {
      id: 'sort',
      header: t('Sort'),
      className: 'w-16 text-center',
      cellClassName: 'text-center text-sm',
      cell: (item) => item.sort,
    },
    {
      id: 'status',
      header: t('Status'),
      className: 'w-20',
      cell: (item) => (
        <StatusBadge
          label={item.visible ? t('Visible') : t('Hidden')}
          variant={item.visible ? 'success' : 'neutral'}
          copyable={false}
          icon={item.visible ? Eye : EyeOff}
        />
      ),
    },
    {
      id: 'actions',
      header: <span className='block text-right'>{t('Actions')}</span>,
      cell: (item) => (
        <StaticRowActions
          editLabel={t('Edit')}
          deleteLabel={t('Delete')}
          menuLabel={t('Open menu')}
          onEdit={() => props.onEdit(item)}
          onDelete={() => setDeleteTarget(item)}
        />
      ),
    },
  ]

  return (
    <>
      <div className='flex flex-wrap items-center justify-between gap-2'>
        <div className='flex items-center gap-2'>
          <Input
            aria-label={t('Search templates...')}
            placeholder={t('Search templates...')}
            value={props.keyword}
            onChange={(e) => props.onKeywordChange(e.target.value)}
            onKeyDown={(e) => e.key === 'Enter' && props.onSearch()}
            className='w-56'
          />
          <Button variant='outline' size='sm' onClick={props.onSearch}>
            {t('Search')}
          </Button>
        </div>
        <div className='flex flex-wrap items-center gap-2'>
          <input
            ref={fileInputRef}
            type='file'
            accept='.json,.xlsx,.xls,.csv'
            className='hidden'
            aria-label={t('Import')}
            data-testid='template-import-input'
            onChange={handleFileChange}
          />
          <Button
            variant='outline'
            size='sm'
            disabled={props.importing}
            onClick={() => fileInputRef.current?.click()}
          >
            <Upload className='mr-1.5 h-4 w-4' aria-hidden='true' />
            {props.importing ? t('Importing...') : t('Import')}
          </Button>
          <DropdownMenu>
            <DropdownMenuTrigger
              render={
                <Button
                  variant='outline'
                  size='sm'
                  disabled={props.exporting}
                />
              }
            >
              <Download className='mr-1.5 h-4 w-4' aria-hidden='true' />
              {props.exporting ? t('Exporting...') : t('Export')}
            </DropdownMenuTrigger>
            <DropdownMenuContent align='end'>
              <DropdownMenuItem onClick={props.onExportJson}>
                {t('Export as JSON')}
              </DropdownMenuItem>
              <DropdownMenuItem onClick={props.onExportExcel}>
                {t('Export as Excel')}
              </DropdownMenuItem>
            </DropdownMenuContent>
          </DropdownMenu>
          <Button size='sm' onClick={props.onCreate}>
            <Plus className='mr-1.5 h-4 w-4' aria-hidden='true' />
            {t('Add Template')}
          </Button>
        </div>
      </div>

      <StaticDataTable
        data={props.items}
        columns={columns}
        getRowKey={(item) => item.id}
        emptyContent={t('No templates found.')}
      />

      {totalPages > 1 && (
        <div className='flex items-center justify-between text-sm'>
          <span className='text-muted-foreground'>
            {t('Total {{count}} templates', { count: props.total })}
          </span>
          <div className='flex gap-1'>
            <Button
              variant='outline'
              size='sm'
              disabled={props.page <= 1}
              onClick={() => props.onPageChange(props.page - 1)}
            >
              {t('Previous')}
            </Button>
            <span className='flex items-center px-2 text-xs'>
              {props.page} / {totalPages}
            </span>
            <Button
              variant='outline'
              size='sm'
              disabled={props.page >= totalPages}
              onClick={() => props.onPageChange(props.page + 1)}
            >
              {t('Next')}
            </Button>
          </div>
        </div>
      )}

      <ConfirmDialog
        open={!!deleteTarget}
        onOpenChange={(open) => !open && setDeleteTarget(null)}
        title={t('Delete Template')}
        desc={t('Are you sure you want to delete "{{name}}"?', {
          name: deleteTarget?.title || '',
        })}
        confirmText={t('Delete')}
        destructive
        handleConfirm={handleDelete}
        isLoading={del.isPending}
      />
    </>
  )
}
