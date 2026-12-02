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
import { useTranslation } from 'react-i18next'

import { Label } from '@/components/ui/label'
import { NativeSelect, NativeSelectOption } from '@/components/ui/native-select'
import type { GroupOption } from '@/features/playground/types'
import { cn } from '@/lib/utils'

import { COMPOSER_FIELD_ATTR } from '../../lib/image-composer'
import type { ImageParamErrors } from '../../lib/images'
import type { ImageModelConfig, ImageParams } from '../../types'

export type ParamFieldsProps = {
  wide: boolean
  disabled: boolean
  models: readonly ImageModelConfig[]
  model: ImageModelConfig | undefined
  params: ImageParams
  errors: ImageParamErrors
  groups: readonly GroupOption[]
  group: string
  onModel: (model: string) => void
  onSize: (size: string) => void
  onQuality: (quality: string) => void
  onCount: (count: number) => void
  onGroup: (group: string) => void
}

function Field(props: {
  id: string
  label: string
  className?: string
  children: React.ReactNode
}) {
  return (
    <div className={cn('min-w-0 space-y-1.5', props.className)}>
      <Label htmlFor={props.id} className='text-xs'>
        {props.label}
      </Label>
      {props.children}
    </div>
  )
}

/**
 * Model, size, quality, number of images and (when the user may bill to several groups) the
 * group. Each select lists only what the chosen model offers; the composer hook keeps the
 * values valid, so there is no free text here.
 */
export function ParamFields(props: ParamFieldsProps) {
  const { t } = useTranslation()
  const model = props.model
  const counts = Array.from({ length: model?.maxImages ?? 1 }, (_, i) => i + 1)
  const showGroup = props.groups.length > 1

  return (
    <div
      className={cn(
        'grid gap-3',
        props.wide
          ? 'grid-cols-[repeat(auto-fit,minmax(9rem,1fr))]'
          : 'grid-cols-2'
      )}
    >
      <Field
        id='image-model'
        label={t('Model')}
        className={props.wide ? undefined : 'col-span-2'}
      >
        <NativeSelect
          {...{ [COMPOSER_FIELD_ATTR]: 'model' }}
          id='image-model'
          className='w-full'
          disabled={props.disabled}
          value={model?.model ?? ''}
          aria-invalid={props.errors.model ? true : undefined}
          onChange={(e) => props.onModel(e.target.value)}
        >
          {props.models.map((m) => (
            <NativeSelectOption key={m.model} value={m.model}>
              {m.model}
            </NativeSelectOption>
          ))}
        </NativeSelect>
      </Field>
      <Field id='image-size' label={t('Size')}>
        <NativeSelect
          {...{ [COMPOSER_FIELD_ATTR]: 'size' }}
          id='image-size'
          className='w-full'
          disabled={props.disabled || !model}
          value={props.params.size}
          aria-invalid={props.errors.size ? true : undefined}
          onChange={(e) => props.onSize(e.target.value)}
        >
          {(model?.sizes ?? []).map((size) => (
            <NativeSelectOption key={size} value={size}>
              {size}
            </NativeSelectOption>
          ))}
        </NativeSelect>
      </Field>
      <Field id='image-quality' label={t('Quality')}>
        <NativeSelect
          {...{ [COMPOSER_FIELD_ATTR]: 'quality' }}
          id='image-quality'
          className='w-full'
          disabled={props.disabled || !model}
          value={props.params.quality}
          aria-invalid={props.errors.quality ? true : undefined}
          onChange={(e) => props.onQuality(e.target.value)}
        >
          {(model?.qualities ?? []).map((quality) => (
            <NativeSelectOption key={quality} value={quality}>
              {quality}
            </NativeSelectOption>
          ))}
        </NativeSelect>
      </Field>
      <Field id='image-count' label={t('Images')}>
        <NativeSelect
          {...{ [COMPOSER_FIELD_ATTR]: 'count' }}
          id='image-count'
          className='w-full'
          disabled={props.disabled || !model}
          value={String(props.params.count)}
          aria-invalid={props.errors.count ? true : undefined}
          onChange={(e) => props.onCount(Number(e.target.value))}
        >
          {counts.map((n) => (
            <NativeSelectOption key={n} value={String(n)}>
              {n}
            </NativeSelectOption>
          ))}
        </NativeSelect>
      </Field>
      {showGroup && (
        <Field id='image-group' label={t('Group')}>
          <NativeSelect
            id='image-group'
            className='w-full'
            disabled={props.disabled}
            value={props.group}
            onChange={(e) => props.onGroup(e.target.value)}
          >
            {props.groups.map((g) => (
              <NativeSelectOption key={g.value} value={g.value}>
                {g.label}
              </NativeSelectOption>
            ))}
          </NativeSelect>
        </Field>
      )}
    </div>
  )
}
