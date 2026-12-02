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
import { Star } from 'lucide-react'
import { useState } from 'react'
import { useTranslation } from 'react-i18next'

import { Button } from '@/components/ui/button'
import { NativeSelect, NativeSelectOption } from '@/components/ui/native-select'

import {
  RANGE_PRESETS,
  activeImageFilterCount,
  rangeForPreset,
  rangePresetOf,
  type RangePreset,
} from '../../lib/image-gallery'
import type { ImageKind, ImageQuery } from '../../types'
import { GallerySearch } from './gallery-search'

export type GalleryToolbarProps = {
  query: ImageQuery
  /** Models the studio offers (the gallery filter lists them, plus the one in the URL). */
  models: readonly string[]
  /** Replaces part of the query (the URL). */
  onChange: (patch: Partial<ImageQuery>) => void
  onClear: () => void
  selecting: boolean
  canSelect: boolean
  onToggleSelecting: () => void
}

/**
 * Filters of the gallery. The showcase only has the prompt search; My images adds favourites,
 * model, type, time range, sort order and the select mode. Every change goes straight to the URL
 * (the server filters), nothing is filtered in the browser.
 */
export function GalleryToolbar(props: GalleryToolbarProps) {
  const { t } = useTranslation()
  const [now] = useState(() => Date.now())
  const query = props.query
  const mine = query.scope === 'mine'
  const range = rangePresetOf(query, now)
  const models =
    query.model && !props.models.includes(query.model)
      ? [...props.models, query.model]
      : props.models

  const rangeLabels: Record<RangePreset | 'custom', string> = {
    all: t('All time'),
    '7d': t('Last 7 days'),
    '30d': t('Last 30 days'),
    custom: t('Custom range'),
  }

  return (
    <div
      role='group'
      aria-label={t('Gallery filters')}
      className='flex flex-wrap items-center gap-2'
    >
      <GallerySearch
        value={query.q}
        onChange={(q) => props.onChange({ q, image: null })}
      />
      {mine && (
        <>
          <NativeSelect
            size='sm'
            aria-label={t('Model')}
            value={query.model ?? ''}
            onChange={(e) => props.onChange({ model: e.target.value || null })}
          >
            <NativeSelectOption value=''>{t('All models')}</NativeSelectOption>
            {models.map((model) => (
              <NativeSelectOption key={model} value={model}>
                {model}
              </NativeSelectOption>
            ))}
          </NativeSelect>
          <NativeSelect
            size='sm'
            aria-label={t('Type')}
            value={query.kind ?? ''}
            onChange={(e) => {
              const kind: ImageKind | null =
                e.target.value === 'generate' || e.target.value === 'edit'
                  ? e.target.value
                  : null
              props.onChange({ kind })
            }}
          >
            <NativeSelectOption value=''>{t('All types')}</NativeSelectOption>
            <NativeSelectOption value='generate'>
              {t('Generated')}
            </NativeSelectOption>
            <NativeSelectOption value='edit'>{t('Edited')}</NativeSelectOption>
          </NativeSelect>
          <NativeSelect
            size='sm'
            aria-label={t('Time range')}
            value={range}
            onChange={(e) => {
              const preset = RANGE_PRESETS.find((p) => p === e.target.value)
              if (preset) props.onChange(rangeForPreset(preset, Date.now()))
            }}
          >
            {range === 'custom' && (
              <NativeSelectOption value='custom'>
                {rangeLabels.custom}
              </NativeSelectOption>
            )}
            {RANGE_PRESETS.map((preset) => (
              <NativeSelectOption key={preset} value={preset}>
                {rangeLabels[preset]}
              </NativeSelectOption>
            ))}
          </NativeSelect>
          <Button
            variant={query.favoritesOnly ? 'secondary' : 'outline'}
            size='sm'
            aria-pressed={query.favoritesOnly}
            onClick={() =>
              props.onChange({ favoritesOnly: !query.favoritesOnly })
            }
          >
            <Star aria-hidden='true' />
            {t('Favorites')}
          </Button>
          <NativeSelect
            size='sm'
            aria-label={t('Sort order')}
            value={query.sort}
            onChange={(e) =>
              props.onChange({
                sort: e.target.value === 'oldest' ? 'oldest' : 'newest',
              })
            }
          >
            <NativeSelectOption value='newest'>
              {t('Newest')}
            </NativeSelectOption>
            <NativeSelectOption value='oldest'>
              {t('Oldest')}
            </NativeSelectOption>
          </NativeSelect>
        </>
      )}
      {activeImageFilterCount(query) > 0 && (
        <Button variant='ghost' size='sm' onClick={props.onClear}>
          {t('Clear filters')}
        </Button>
      )}
      {mine && (
        <Button
          className='ms-auto'
          variant={props.selecting ? 'secondary' : 'outline'}
          size='sm'
          aria-pressed={props.selecting}
          disabled={!props.canSelect && !props.selecting}
          onClick={props.onToggleSelecting}
        >
          {t('Select')}
        </Button>
      )}
    </div>
  )
}
