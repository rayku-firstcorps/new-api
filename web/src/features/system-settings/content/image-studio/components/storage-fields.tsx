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
import { useFormContext, useWatch } from 'react-hook-form'
import { useTranslation } from 'react-i18next'

import { PasswordInput } from '@/components/password-input'
import { StatusBadge } from '@/components/status-badge'
import {
  FormControl,
  FormDescription,
  FormField,
  FormItem,
  FormLabel,
  FormMessage,
} from '@/components/ui/form'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { RadioGroup, RadioGroupItem } from '@/components/ui/radio-group'
import { Switch } from '@/components/ui/switch'
import {
  SettingsFormGrid,
  SettingsSwitchContent,
  SettingsSwitchItem,
} from '@/features/system-settings/components/settings-form-layout'

import type { ImageStudioFormValues } from '../lib/schema'

type StorageFieldsProps = {
  /** From `GET /api/admin/images/storage`; `undefined` while loading or when it failed. */
  secretConfigured: boolean | undefined
}

function SecretStatus(props: { configured: boolean | undefined }) {
  const { t } = useTranslation()
  if (props.configured === undefined) return null
  return (
    <StatusBadge
      label={props.configured ? t('Configured') : t('Not set')}
      variant={props.configured ? 'success' : 'neutral'}
      copyable={false}
    />
  )
}

/** Driver choice and the fields of the chosen driver. */
export function StorageFields(props: StorageFieldsProps) {
  const { t } = useTranslation()
  const form = useFormContext<ImageStudioFormValues>()
  const driver = useWatch({ control: form.control, name: 'storage_driver' })
  const secretTyped =
    useWatch({ control: form.control, name: 's3_secret' }) !== ''

  return (
    <div className='flex min-w-0 flex-col gap-4'>
      <FormField
        control={form.control}
        name='storage_driver'
        render={({ field }) => (
          <FormItem>
            <FormLabel id='image-studio-driver-label'>
              {t('Storage driver')}
            </FormLabel>
            <RadioGroup
              aria-labelledby='image-studio-driver-label'
              value={field.value}
              onValueChange={(value) => {
                if (value === 'local' || value === 's3') field.onChange(value)
              }}
              className='sm:grid-cols-2'
            >
              <div className='flex items-center gap-2'>
                <RadioGroupItem id='image-studio-driver-local' value='local' />
                <Label htmlFor='image-studio-driver-local'>
                  {t('Local directory')}
                </Label>
              </div>
              <div className='flex items-center gap-2'>
                <RadioGroupItem id='image-studio-driver-s3' value='s3' />
                <Label htmlFor='image-studio-driver-s3'>
                  {t('S3-compatible storage')}
                </Label>
              </div>
            </RadioGroup>
            <FormDescription>
              {t(
                'Switching the driver only affects new images. Images already saved stay where they are.'
              )}
            </FormDescription>
            <FormMessage />
          </FormItem>
        )}
      />

      {driver === 'local' ? (
        <FormField
          control={form.control}
          name='local_dir'
          render={({ field }) => (
            <FormItem>
              <FormLabel>{t('Local directory')}</FormLabel>
              <FormControl>
                <Input autoComplete='off' {...field} />
              </FormControl>
              <FormDescription>
                {t(
                  'Relative to the working directory of the server unless it is an absolute path. With several server nodes, use a shared volume or S3-compatible storage.'
                )}
              </FormDescription>
              <FormMessage />
            </FormItem>
          )}
        />
      ) : (
        <SettingsFormGrid>
          <FormField
            control={form.control}
            name='s3_endpoint'
            render={({ field }) => (
              <FormItem>
                <FormLabel>{t('Endpoint')}</FormLabel>
                <FormControl>
                  <Input
                    autoComplete='off'
                    placeholder='https://s3.example.com'
                    {...field}
                  />
                </FormControl>
                <FormDescription>
                  {t('Origin only, without a path. Leave empty for AWS S3.')}
                </FormDescription>
                <FormMessage />
              </FormItem>
            )}
          />
          <FormField
            control={form.control}
            name='s3_region'
            render={({ field }) => (
              <FormItem>
                <FormLabel>{t('Region')}</FormLabel>
                <FormControl>
                  <Input
                    autoComplete='off'
                    placeholder='us-east-1'
                    {...field}
                  />
                </FormControl>
                <FormMessage />
              </FormItem>
            )}
          />
          <FormField
            control={form.control}
            name='s3_bucket'
            render={({ field }) => (
              <FormItem>
                <FormLabel>{t('Bucket')}</FormLabel>
                <FormControl>
                  <Input autoComplete='off' {...field} />
                </FormControl>
                <FormMessage />
              </FormItem>
            )}
          />
          <FormField
            control={form.control}
            name='s3_prefix'
            render={({ field }) => (
              <FormItem>
                <FormLabel>{t('Key prefix')}</FormLabel>
                <FormControl>
                  <Input autoComplete='off' placeholder='images/' {...field} />
                </FormControl>
                <FormDescription>
                  {t('Optional folder inside the bucket.')}
                </FormDescription>
                <FormMessage />
              </FormItem>
            )}
          />
          <FormField
            control={form.control}
            name='s3_access_key_id'
            render={({ field }) => (
              <FormItem>
                <FormLabel>{t('Access key ID')}</FormLabel>
                <FormControl>
                  <Input autoComplete='off' {...field} />
                </FormControl>
                <FormMessage />
              </FormItem>
            )}
          />
          <FormField
            control={form.control}
            name='s3_secret'
            render={({ field }) => (
              <FormItem>
                <div className='flex items-center justify-between gap-2'>
                  <FormLabel>{t('Secret access key')}</FormLabel>
                  {secretTyped ? null : (
                    <SecretStatus configured={props.secretConfigured} />
                  )}
                </div>
                <FormControl>
                  <PasswordInput
                    autoComplete='new-password'
                    placeholder={
                      props.secretConfigured
                        ? t('Leave empty to keep the current secret')
                        : t('Enter the secret access key')
                    }
                    {...field}
                  />
                </FormControl>
                <FormDescription>
                  {t(
                    'The secret is write-only: it is never shown again. Enter a new value to replace it.'
                  )}
                </FormDescription>
                <FormMessage />
              </FormItem>
            )}
          />
          <FormField
            control={form.control}
            name='s3_force_path_style'
            render={({ field }) => (
              <SettingsSwitchItem>
                <SettingsSwitchContent>
                  <FormLabel>{t('Use path-style addressing')}</FormLabel>
                  <FormDescription>
                    {t(
                      'Needed by most self-hosted S3-compatible servers, which do not support bucket sub-domains.'
                    )}
                  </FormDescription>
                </SettingsSwitchContent>
                <FormControl>
                  <Switch
                    checked={field.value}
                    onCheckedChange={field.onChange}
                  />
                </FormControl>
                <FormMessage />
              </SettingsSwitchItem>
            )}
          />
        </SettingsFormGrid>
      )}
    </div>
  )
}
