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
import { useMutation } from '@tanstack/react-query'
import { CheckCircle2, XCircle } from 'lucide-react'
import { useTranslation } from 'react-i18next'

import { Button } from '@/components/ui/button'
import { handleServerError } from '@/lib/handle-server-error'

import { testImageStorage } from '../api'
import type { StorageTestReason } from '../constants'

type StorageTestProps = {
  /** The test uses the saved settings, so unsaved edits must be saved first. */
  hasUnsavedChanges: boolean
}

function useReasonText() {
  const { t } = useTranslation()
  return (reason: StorageTestReason): string => {
    switch (reason) {
      case 'not_configured':
        return t(
          'Storage is not configured. Check the settings, save them and test again.'
        )
      case 'access_denied':
        return t(
          'Access was denied. Check the access key, the secret and the bucket permissions.'
        )
      case 'verify_failed':
        return t(
          'A test file was written but could not be read back correctly.'
        )
      default:
        return t('The storage could not be reached or written to.')
    }
  }
}

/**
 * "Test storage": writes, reads back and deletes a probe file on the saved driver. Only the result
 * (or a reason code) is shown; the server never returns addresses, credentials or upstream text.
 */
export function StorageTest(props: StorageTestProps) {
  const { t } = useTranslation()
  const reasonText = useReasonText()
  const test = useMutation({
    mutationFn: testImageStorage,
    onError: (error) =>
      handleServerError(error, t('Failed to test the storage')),
  })
  const result = test.data

  return (
    <div className='flex min-w-0 flex-col gap-2'>
      <div className='flex flex-wrap items-center gap-3'>
        <Button
          type='button'
          variant='outline'
          onClick={() => test.mutate()}
          disabled={test.isPending || props.hasUnsavedChanges}
        >
          {test.isPending ? t('Testing...') : t('Test storage')}
        </Button>
        {props.hasUnsavedChanges ? (
          <span className='text-muted-foreground text-xs'>
            {t('Save your changes first. The test uses the saved settings.')}
          </span>
        ) : null}
      </div>
      <div role='status' aria-live='polite' className='min-w-0 text-sm'>
        {result?.ok === true && !test.isPending ? (
          <p className='text-success flex items-center gap-1.5'>
            <CheckCircle2 className='size-4 shrink-0' aria-hidden='true' />
            {t('Storage test passed')}
          </p>
        ) : null}
        {result?.ok === false && !test.isPending ? (
          <p className='text-destructive flex items-start gap-1.5'>
            <XCircle className='mt-0.5 size-4 shrink-0' aria-hidden='true' />
            <span className='min-w-0'>
              {reasonText(result.reason)}{' '}
              <code className='font-mono text-xs'>{result.reason}</code>
            </span>
          </p>
        ) : null}
      </div>
    </div>
  )
}
