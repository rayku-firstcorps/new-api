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
import { zodResolver } from '@hookform/resolvers/zod'
import { useMutation, useQueryClient } from '@tanstack/react-query'
import { TriangleAlert } from 'lucide-react'
import { useEffect, useId, useMemo } from 'react'
import { useForm } from 'react-hook-form'
import { useTranslation } from 'react-i18next'
import { toast } from 'sonner'

import { TagInput } from '@/components/tag-input'
import { Alert, AlertDescription } from '@/components/ui/alert'
import {
  Form,
  FormControl,
  FormDescription,
  FormField,
  FormItem,
  FormLabel,
  FormMessage,
} from '@/components/ui/form'
import { Input } from '@/components/ui/input'
import { NativeSelect, NativeSelectOption } from '@/components/ui/native-select'
import { Separator } from '@/components/ui/separator'
import { imageKeys } from '@/features/images/hooks/query-keys'
import { handleServerError } from '@/lib/handle-server-error'
import { requireServerSuccess } from '@/lib/server-error-message'

import { updateSystemOption } from '../../api'
import { FormDirtyIndicator } from '../../components/form-dirty-indicator'
import {
  SettingsForm,
  SettingsFormGrid,
} from '../../components/settings-form-layout'
import { SettingsPageFormActions } from '../../components/settings-page-context'
import { SettingsSection } from '../../components/settings-section'
import type { ContentSettings } from '../../types'
import { safeNumberFieldProps } from '../../utils/numeric-field'
import { ModelsEditor } from './components/models-editor'
import { StorageFields } from './components/storage-fields'
import { StorageTest } from './components/storage-test'
import { IMAGE_STUDIO_LIMITS } from './constants'
import {
  imageStudioKeys,
  useImageStorageStatus,
  useSystemGroups,
} from './hooks/use-image-studio-data'
import { settingErrorOf } from './lib/errors'
import {
  buildOptionUpdates,
  createImageStudioSchema,
  settingsToFormValues,
  type ImageStudioFormValues,
} from './lib/schema'

type ImageStudioSectionProps = {
  settings: ContentSettings
}

function GroupHeading(props: { id: string; title: string; hint?: string }) {
  return (
    <div>
      <h4 id={props.id} className='font-medium'>
        {props.title}
      </h4>
      {props.hint ? (
        <p className='text-muted-foreground mt-1 text-xs'>{props.hint}</p>
      ) : null}
    </div>
  )
}

/**
 * System settings: models, limits, showcase hosts and storage of the Images pages. Values are
 * written one `image_studio_setting.*` option at a time, only the ones that changed. The S3 secret
 * is write-only: it is never read back, and an empty field keeps the stored value.
 */
export function ImageStudioSection(props: ImageStudioSectionProps) {
  const { t } = useTranslation()
  const queryClient = useQueryClient()
  const status = useImageStorageStatus()
  const groups = useSystemGroups()
  const groupTitleId = useId()
  const modelsTitleId = useId()
  const limitsTitleId = useId()
  const showcaseTitleId = useId()
  const storageTitleId = useId()

  const saved = useMemo(
    () => settingsToFormValues(props.settings),
    [props.settings]
  )
  const savedKey = JSON.stringify(saved)
  const schema = useMemo(() => createImageStudioSchema(t), [t])
  const form = useForm<ImageStudioFormValues>({
    resolver: zodResolver(schema),
    defaultValues: saved,
  })

  useEffect(() => {
    form.reset(saved)
    // `savedKey` covers every value of `saved`; a new object with equal values must not reset edits.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [savedKey, form])

  const save = useMutation({
    mutationFn: async (values: ImageStudioFormValues) => {
      const updates = buildOptionUpdates(values, saved)
      for (const update of updates) {
        requireServerSuccess(await updateSystemOption(update))
      }
      return updates.length
    },
    onSuccess: (count, values) => {
      form.reset({ ...values, s3_secret: '' })
      if (count === 0) {
        toast.info(t('There is nothing to save'))
        return
      }
      toast.success(t('Setting updated successfully'))
    },
    onError: (error) => {
      const mapped = settingErrorOf(error)
      if (!mapped) {
        handleServerError(error, t('Failed to update setting'))
        return
      }
      form.setError(mapped.field, { type: 'server', message: mapped.message })
      toast.error(
        t('Some settings were not saved. Check the highlighted fields.')
      )
    },
    onSettled: () => {
      void queryClient.invalidateQueries({ queryKey: ['system-options'] })
      void queryClient.invalidateQueries({
        queryKey: imageStudioKeys.unpricedModels,
      })
      void queryClient.invalidateQueries({
        queryKey: imageStudioKeys.storageStatus,
      })
      void queryClient.invalidateQueries({ queryKey: imageKeys.config() })
    },
  })

  const onSubmit = form.handleSubmit(
    (values) => save.mutate(values),
    () =>
      toast.error(
        t('Some fields need attention. Check the highlighted fields.')
      )
  )

  const isDirty = form.formState.isDirty
  const boundGroup = form.watch('group')
  // A saved group that no longer exists must stay selectable, or the form would silently change it.
  const groupChoices = useMemo(() => {
    const names = groups.data ?? []
    return boundGroup === '' || names.includes(boundGroup)
      ? names
      : [boundGroup, ...names]
  }, [groups.data, boundGroup])
  const limits = IMAGE_STUDIO_LIMITS

  return (
    <SettingsSection title={t('Image Studio')} className='gap-6'>
      <Form {...form}>
        <FormDirtyIndicator isDirty={isDirty} />
        <SettingsForm onSubmit={onSubmit} noValidate>
          <SettingsPageFormActions
            onSave={() => void onSubmit()}
            isSaving={save.isPending}
            saveLabel='Save image studio settings'
          />

          <div
            role='group'
            aria-labelledby={groupTitleId}
            className='flex min-w-0 flex-col gap-4'
          >
            <GroupHeading
              id={groupTitleId}
              title={t('Group for Images')}
              hint={t(
                "Every image request runs in this group (its channels and price ratio), whatever the user's own group."
              )}
            />
            <FormField
              control={form.control}
              name='group'
              render={({ field }) => (
                <FormItem>
                  <FormLabel>{t('Group for Images')}</FormLabel>
                  <FormControl>
                    <NativeSelect
                      className='w-full'
                      {...field}
                      value={field.value}
                    >
                      <NativeSelectOption value=''>
                        {t('Not set (image generation off)')}
                      </NativeSelectOption>
                      {groupChoices.map((name) => (
                        <NativeSelectOption key={name} value={name}>
                          {name}
                        </NativeSelectOption>
                      ))}
                    </NativeSelect>
                  </FormControl>
                  <FormMessage />
                </FormItem>
              )}
            />
            {boundGroup === '' && (
              <Alert>
                <TriangleAlert aria-hidden='true' />
                <AlertDescription>
                  {t(
                    'No group is set, so nobody can generate or edit images. Browsing still works.'
                  )}
                </AlertDescription>
              </Alert>
            )}
          </div>

          <Separator />

          <div
            role='group'
            aria-labelledby={modelsTitleId}
            className='flex min-w-0 flex-col gap-4'
          >
            <GroupHeading
              id={modelsTitleId}
              title={t('Models')}
              hint={t(
                'Models offered on the Images pages. A user can only pick a model that is also available to their group.'
              )}
            />
            <ModelsEditor />
          </div>

          <Separator />

          <div
            role='group'
            aria-labelledby={limitsTitleId}
            className='flex min-w-0 flex-col gap-4'
          >
            <GroupHeading
              id={limitsTitleId}
              title={t('Limits')}
              hint={t(
                'The server enforces every limit; the page only mirrors them.'
              )}
            />
            <SettingsFormGrid>
              <FormField
                control={form.control}
                name='max_prompt_chars'
                render={({ field }) => (
                  <FormItem>
                    <FormLabel>{t('Maximum prompt length')}</FormLabel>
                    <FormControl>
                      <Input
                        type='number'
                        min={limits.promptChars.min}
                        max={limits.promptChars.max}
                        step={1}
                        {...safeNumberFieldProps(field)}
                      />
                    </FormControl>
                    <FormDescription>
                      {t('Characters per prompt.')}
                    </FormDescription>
                    <FormMessage />
                  </FormItem>
                )}
              />
              <FormField
                control={form.control}
                name='max_upload_mb'
                render={({ field }) => (
                  <FormItem>
                    <FormLabel>{t('Maximum upload size (MB)')}</FormLabel>
                    <FormControl>
                      <Input
                        type='number'
                        min={limits.uploadMb.min}
                        max={limits.uploadMb.max}
                        step='any'
                        {...safeNumberFieldProps(field)}
                      />
                    </FormControl>
                    <FormDescription>
                      {t('For images users upload to edit. At most 64 MB.')}
                    </FormDescription>
                    <FormMessage />
                  </FormItem>
                )}
              />
              <FormField
                control={form.control}
                name='max_images_per_user'
                render={({ field }) => (
                  <FormItem>
                    <FormLabel>{t('Images per user')}</FormLabel>
                    <FormControl>
                      <Input
                        type='number'
                        min={limits.imagesPerUser.min}
                        max={limits.imagesPerUser.max}
                        step={1}
                        {...safeNumberFieldProps(field)}
                      />
                    </FormControl>
                    <FormDescription>
                      {t('How many images one user can keep in their library.')}
                    </FormDescription>
                    <FormMessage />
                  </FormItem>
                )}
              />
              <FormField
                control={form.control}
                name='max_running_jobs_per_user'
                render={({ field }) => (
                  <FormItem>
                    <FormLabel>{t('Running jobs per user')}</FormLabel>
                    <FormControl>
                      <Input
                        type='number'
                        min={limits.runningJobs.min}
                        max={limits.runningJobs.max}
                        step={1}
                        {...safeNumberFieldProps(field)}
                      />
                    </FormControl>
                    <FormDescription>
                      {t('Jobs one user can have waiting or running at once.')}
                    </FormDescription>
                    <FormMessage />
                  </FormItem>
                )}
              />
              <FormField
                control={form.control}
                name='jobs_per_minute_per_user'
                render={({ field }) => (
                  <FormItem>
                    <FormLabel>{t('Jobs per minute per user')}</FormLabel>
                    <FormControl>
                      <Input
                        type='number'
                        min={limits.jobsPerMinute.min}
                        max={limits.jobsPerMinute.max}
                        step={1}
                        {...safeNumberFieldProps(field)}
                      />
                    </FormControl>
                    <FormMessage />
                  </FormItem>
                )}
              />
              <FormField
                control={form.control}
                name='job_timeout_seconds'
                render={({ field }) => (
                  <FormItem>
                    <FormLabel>{t('Job timeout (seconds)')}</FormLabel>
                    <FormControl>
                      <Input
                        type='number'
                        min={limits.jobTimeoutSeconds.min}
                        max={limits.jobTimeoutSeconds.max}
                        step={1}
                        {...safeNumberFieldProps(field)}
                      />
                    </FormControl>
                    <FormDescription>
                      {t('Between 30 and 1800 seconds.')}
                    </FormDescription>
                    <FormMessage />
                  </FormItem>
                )}
              />
            </SettingsFormGrid>
          </div>

          <Separator />

          <div
            role='group'
            aria-labelledby={showcaseTitleId}
            className='flex min-w-0 flex-col gap-4'
          >
            <GroupHeading
              id={showcaseTitleId}
              title={t('Showcase')}
              hint={t(
                'Template images may be shown from these hosts over https, in addition to this site.'
              )}
            />
            <FormField
              control={form.control}
              name='showcase_hosts'
              render={({ field }) => (
                <FormItem>
                  <FormLabel>{t('Allowed image hosts')}</FormLabel>
                  <FormControl>
                    <TagInput
                      value={field.value}
                      onChange={(hosts) =>
                        field.onChange(hosts.map((host) => host.toLowerCase()))
                      }
                      placeholder='images.example.com'
                      aria-label={t('Allowed image hosts')}
                    />
                  </FormControl>
                  <FormDescription>
                    {t('Press Enter after each host name.')}
                  </FormDescription>
                  <FormMessage />
                </FormItem>
              )}
            />
          </div>

          <Separator />

          <div
            role='group'
            aria-labelledby={storageTitleId}
            className='flex min-w-0 flex-col gap-4'
          >
            <GroupHeading
              id={storageTitleId}
              title={t('Storage')}
              hint={t('Where generated and uploaded images are kept.')}
            />
            <StorageFields
              secretConfigured={status.data?.s3_secret_configured}
            />
            <StorageTest hasUnsavedChanges={isDirty} />
          </div>
        </SettingsForm>
      </Form>
    </SettingsSection>
  )
}
