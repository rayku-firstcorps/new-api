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
import { Plus, Trash2, TriangleAlert } from 'lucide-react'
import { useMemo } from 'react'
import { useFieldArray, useFormContext } from 'react-hook-form'
import { useTranslation } from 'react-i18next'

import { MultiSelect } from '@/components/multi-select'
import { Alert, AlertDescription } from '@/components/ui/alert'
import { Button } from '@/components/ui/button'
import { ComboboxInput } from '@/components/ui/combobox-input'
import {
  FormControl,
  FormDescription,
  FormField,
  FormItem,
  FormLabel,
  FormMessage,
} from '@/components/ui/form'
import { Input } from '@/components/ui/input'
import { Switch } from '@/components/ui/switch'
import { safeNumberFieldProps } from '@/features/system-settings/utils/numeric-field'

import {
  IMAGE_STUDIO_LIMITS,
  IMAGE_STUDIO_QUALITIES,
  IMAGE_STUDIO_SIZE_PRESETS,
} from '../constants'
import {
  useEnabledModelNames,
  useUnpricedImageModels,
} from '../hooks/use-image-studio-data'
import { NEW_MODEL_ROW, type ImageStudioFormValues } from '../lib/schema'

const SIZE_OPTIONS = IMAGE_STUDIO_SIZE_PRESETS.map((size) => ({
  value: size,
  label: size,
}))
const QUALITY_OPTIONS = IMAGE_STUDIO_QUALITIES.map((quality) => ({
  value: quality,
  label: quality,
}))

type ModelRowProps = {
  index: number
  modelOptions: { value: string; label: string }[]
  /** Saved models without a price: every request for them would be refused. */
  unpricedNames: ReadonlySet<string>
  onRemove: () => void
}

function ModelRow(props: ModelRowProps) {
  const { t } = useTranslation()
  const form = useFormContext<ImageStudioFormValues>()
  const name = form.watch(`models.${props.index}.model`)
  const rowLabel = name || t('New model')

  return (
    <div
      role='group'
      aria-label={rowLabel}
      className='bg-muted/20 flex min-w-0 flex-col gap-4 rounded-xl border p-3'
    >
      <div className='flex items-start gap-2'>
        <FormField
          control={form.control}
          name={`models.${props.index}.model`}
          render={({ field }) => (
            <FormItem className='min-w-0 flex-1'>
              <FormLabel>{t('Model name')}</FormLabel>
              <FormControl>
                <ComboboxInput
                  options={props.modelOptions}
                  value={field.value}
                  onValueChange={field.onChange}
                  allowCustomValue
                  placeholder={t('Select or type a model name')}
                  emptyText={t('No enabled model matches')}
                  aria-label={t('Model name')}
                />
              </FormControl>
              <FormMessage />
            </FormItem>
          )}
        />
        <Button
          type='button'
          variant='ghost'
          size='icon-sm'
          className='mt-6'
          onClick={props.onRemove}
          aria-label={t('Remove model {{name}}', { name: rowLabel })}
        >
          <Trash2 aria-hidden='true' />
        </Button>
      </div>

      {props.unpricedNames.has(name) && (
        <Alert>
          <TriangleAlert aria-hidden='true' />
          <AlertDescription>
            {t(
              'This model has no price set, so users cannot generate with it. Set its price in the pricing settings.'
            )}
          </AlertDescription>
        </Alert>
      )}

      <div className='grid min-w-0 gap-4 md:grid-cols-2'>
        <FormField
          control={form.control}
          name={`models.${props.index}.sizes`}
          render={({ field }) => (
            <FormItem className='min-w-0'>
              <FormLabel>{t('Sizes')}</FormLabel>
              <FormControl>
                <MultiSelect
                  options={SIZE_OPTIONS}
                  selected={field.value}
                  onChange={field.onChange}
                  allowCreate
                  createLabel={t('Add size "{{value}}"')}
                  placeholder={t('Add a size such as 1024x1024')}
                />
              </FormControl>
              <FormMessage />
            </FormItem>
          )}
        />
        <FormField
          control={form.control}
          name={`models.${props.index}.qualities`}
          render={({ field }) => (
            <FormItem className='min-w-0'>
              <FormLabel>{t('Qualities')}</FormLabel>
              <FormControl>
                <MultiSelect
                  options={QUALITY_OPTIONS}
                  selected={field.value}
                  onChange={field.onChange}
                  placeholder={t('Choose qualities')}
                />
              </FormControl>
              <FormMessage />
            </FormItem>
          )}
        />
        <FormField
          control={form.control}
          name={`models.${props.index}.max_n`}
          render={({ field }) => (
            <FormItem className='min-w-0'>
              <FormLabel>{t('Images per request')}</FormLabel>
              <FormControl>
                <Input
                  type='number'
                  min={IMAGE_STUDIO_LIMITS.maxN.min}
                  max={IMAGE_STUDIO_LIMITS.maxN.max}
                  step={1}
                  {...safeNumberFieldProps(field)}
                />
              </FormControl>
              <FormDescription>
                {t('The most images one request may ask for, from 1 to 4.')}
              </FormDescription>
              <FormMessage />
            </FormItem>
          )}
        />
        <FormField
          control={form.control}
          name={`models.${props.index}.supports_edit`}
          render={({ field }) => (
            <FormItem className='flex min-w-0 flex-row items-center justify-between gap-4 space-y-0 self-end py-2'>
              <div className='min-w-0 space-y-0.5'>
                <FormLabel>{t('Supports editing')}</FormLabel>
                <FormDescription>
                  {t('Lets users edit an existing image with this model.')}
                </FormDescription>
              </div>
              <FormControl>
                <Switch
                  checked={field.value}
                  onCheckedChange={field.onChange}
                />
              </FormControl>
            </FormItem>
          )}
        />
      </div>
    </div>
  )
}

/** The list of models offered on the Images pages, one card per model. */
export function ModelsEditor() {
  const { t } = useTranslation()
  const form = useFormContext<ImageStudioFormValues>()
  const { fields, append, remove } = useFieldArray({
    control: form.control,
    name: 'models',
  })
  const enabledModels = useEnabledModelNames()
  const modelOptions = useMemo(
    () => (enabledModels.data ?? []).map((id) => ({ value: id, label: id })),
    [enabledModels.data]
  )
  const unpriced = useUnpricedImageModels()
  const unpricedNames = useMemo(
    () => new Set(unpriced.data ?? []),
    [unpriced.data]
  )
  const listError = form.formState.errors.models
  const listMessage = listError?.root?.message ?? listError?.message

  return (
    <div className='flex min-w-0 flex-col gap-3'>
      {fields.length === 0 ? (
        <p className='text-muted-foreground rounded-lg border border-dashed p-4 text-sm'>
          {t(
            'No image models yet. Until you add one, nobody can generate images.'
          )}
        </p>
      ) : (
        fields.map((field, index) => (
          <ModelRow
            key={field.id}
            index={index}
            modelOptions={modelOptions}
            unpricedNames={unpricedNames}
            onRemove={() => remove(index)}
          />
        ))
      )}
      {listMessage ? (
        <p role='alert' className='text-destructive text-sm'>
          {listMessage}
        </p>
      ) : null}
      <div>
        <Button
          type='button'
          variant='outline'
          size='sm'
          disabled={fields.length >= IMAGE_STUDIO_LIMITS.maxModels}
          onClick={() => append({ ...NEW_MODEL_ROW })}
        >
          <Plus data-icon='inline-start' aria-hidden='true' />
          {t('Add model')}
        </Button>
      </div>
    </div>
  )
}
