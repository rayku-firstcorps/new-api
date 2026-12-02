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
import { Trash2 } from 'lucide-react'
import { useTranslation } from 'react-i18next'

import { Button } from '@/components/ui/button'

/** Shown while selecting: how many are picked and what to do with them (My images only). */
export function SelectionBar(props: {
  count: number
  loadedCount: number
  onSelectAll: () => void
  onDelete: () => void
  onCancel: () => void
}) {
  const { t } = useTranslation()
  return (
    <div
      role='region'
      aria-label={t('Selection')}
      className='bg-card sticky bottom-4 z-10 flex flex-wrap items-center gap-2 rounded-xl border p-2 shadow-lg'
    >
      <p className='ps-2 text-sm font-medium' aria-live='polite'>
        {t('{{count}} selected', { count: props.count })}
      </p>
      <div className='ms-auto flex flex-wrap items-center gap-2'>
        <Button
          variant='ghost'
          size='sm'
          disabled={props.count >= props.loadedCount}
          onClick={props.onSelectAll}
        >
          {t('Select all loaded')}
        </Button>
        <Button
          variant='destructive'
          size='sm'
          disabled={props.count === 0}
          onClick={props.onDelete}
        >
          <Trash2 aria-hidden='true' />
          {t('Delete')}
        </Button>
        <Button variant='outline' size='sm' onClick={props.onCancel}>
          {t('Cancel')}
        </Button>
      </div>
    </div>
  )
}
