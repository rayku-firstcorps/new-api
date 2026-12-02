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
import { useCallback, useRef, useState } from 'react'

import { trackImageSubmitted } from '../lib/image-analytics'
import { newIdempotencyKey } from '../lib/image-composer'
import {
  keepIdempotencyKey,
  resolveIdempotencyKey,
  submitFailureOf,
  type IdempotencyState,
  type SubmitFailure,
} from '../lib/image-submit'
import { paramsSignature } from '../lib/images'
import type { ImageJob, ImageParams } from '../types'
import { useCreateImageJob } from './use-image-jobs'

/**
 * Submits the composer's request. The idempotency key is created per request and kept in memory:
 * it survives only an attempt whose outcome is unknown (no answer, timeout, server error), so a
 * retry of the very same request cannot be billed twice, while changing anything or generating
 * again after an accepted job uses a new key. A second click while a submit is in flight is
 * ignored.
 */
export function useImageSubmit(args: { onAccepted: (job: ImageJob) => void }) {
  const { onAccepted } = args
  const { mutateAsync } = useCreateImageJob()
  const keyRef = useRef<IdempotencyState>(null)
  const busyRef = useRef(false)
  const [pending, setPending] = useState(false)
  const [failure, setFailure] = useState<SubmitFailure | null>(null)

  const submit = useCallback(
    async (
      params: ImageParams,
      group: string,
      canvasId: string | null = null
    ) => {
      if (busyRef.current) return null
      busyRef.current = true
      setPending(true)
      setFailure(null)
      const signature = `${group}|${paramsSignature(params)}`
      const keyed = resolveIdempotencyKey(
        keyRef.current,
        signature,
        newIdempotencyKey
      )
      keyRef.current = keyed
      try {
        const job = await mutateAsync({
          ...params,
          group,
          canvasId,
          idempotencyKey: keyed.key,
        })
        keyRef.current = null
        trackImageSubmitted(job)
        onAccepted(job)
        return job
      } catch (error) {
        if (!keepIdempotencyKey(error)) keyRef.current = null
        setFailure(submitFailureOf(error))
        return null
      } finally {
        busyRef.current = false
        setPending(false)
      }
    },
    [mutateAsync, onAccepted]
  )

  const clearFailure = useCallback(() => setFailure(null), [])
  return { submit, pending, failure, clearFailure }
}
