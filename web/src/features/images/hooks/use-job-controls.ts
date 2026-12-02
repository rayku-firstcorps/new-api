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
import { useCallback } from 'react'
import { useTranslation } from 'react-i18next'
import { toast } from 'sonner'

import { imageErrorCode } from '../lib/errors'
import type { ImageJob } from '../types'
import { useCancelImageJob } from './use-image-jobs'

/**
 * What the request cards and the canvas's request nodes do with a job. Cancel really cancels a
 * queued request; if it started in the meantime the server answers `IMAGE_ALREADY_RUNNING` and the
 * user is told to stop waiting instead. Stopping to wait only hides the job: a running request
 * keeps going on the server and its result is still saved and billed, which the toast says. Toasts
 * never repeat the prompt.
 */
export function useJobControls(dismiss: (id: string) => void) {
  const { t } = useTranslation()
  const cancel = useCancelImageJob()
  const { mutate } = cancel

  const cancelJob = useCallback(
    (id: string) => {
      mutate(id, {
        onError: (error) => {
          if (imageErrorCode(error) === 'IMAGE_ALREADY_RUNNING') {
            toast.info(
              t(
                'It has already started and cannot be canceled. You can stop waiting instead.'
              )
            )
            return
          }
          toast.error(t("Couldn't cancel the request."))
        },
      })
    },
    [mutate, t]
  )

  const stopWaiting = useCallback(
    (job: Pick<ImageJob, 'id' | 'status'>) => {
      dismiss(job.id)
      if (job.status === 'running') {
        toast.info(
          t(
            'You stopped waiting. The result will still be saved to My images and billed.'
          )
        )
      }
    },
    [dismiss, t]
  )

  return {
    cancelJob,
    stopWaiting,
    /** The job whose cancel request is in flight. */
    cancelingId: cancel.isPending ? (cancel.variables ?? null) : null,
  }
}
