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
import {
  useMutation,
  useQuery,
  useQueryClient,
  type QueryClient,
} from '@tanstack/react-query'

import {
  cancelImageJob,
  createImageJob,
  getImageJob,
  listActiveImageJobs,
} from '../api'
import { isTerminal, nextPollDelay } from '../lib/images'
import type { CreateImageJobInput, ImageJob } from '../types'
import { imageKeys } from './query-keys'

/**
 * Submits a job. The server answers 202 within seconds and generates in the background; the
 * caller keeps the idempotency key in memory (never storage) and reuses it for a network retry of
 * the same request, so nothing is billed twice. Failures are shown by the caller (they carry an
 * `IMAGE_*` code), so there is no automatic toast.
 */
export function useCreateImageJob() {
  const client = useQueryClient()
  return useMutation({
    mutationFn: (input: CreateImageJobInput) => createImageJob(input),
    meta: { errorToast: false },
    onSuccess: (job) => {
      client.setQueryData(imageKeys.job(job.id), job)
      void client.invalidateQueries({ queryKey: imageKeys.activeJobs() })
    },
  })
}

/**
 * Query options of one job's poll, shared by `useImageJob` and the tracker's `useQueries` so both
 * hit the same cache entry. Polls every 2-5 seconds (growing; every 15 seconds while the tab is
 * hidden) until the job is terminal. A finished job refreshes the library and the canvases, so its
 * images show up without a reload. The job itself is the source of truth for the outcome: nothing is read from
 * the URL.
 */
export function imageJobQueryOptions(id: string | null, client: QueryClient) {
  return {
    queryKey: imageKeys.job(id ?? ''),
    enabled: id !== null,
    queryFn: async ({ signal }: { signal: AbortSignal }) => {
      const job = await getImageJob(id as string, { signal })
      if (isTerminal(job.status)) {
        void client.invalidateQueries({ queryKey: imageKeys.library() })
        void client.invalidateQueries({ queryKey: imageKeys.activeJobs() })
        // The server put the results on the canvas that was active at submission.
        void client.invalidateQueries({ queryKey: imageKeys.canvases() })
      }
      return job
    },
    refetchInterval: (query: {
      state: { data?: ImageJob; dataUpdateCount: number }
    }) => {
      const job = query.state.data
      if (job && isTerminal(job.status)) return false
      const hidden =
        typeof document !== 'undefined' && document.visibilityState === 'hidden'
      return nextPollDelay(query.state.dataUpdateCount, hidden)
    },
    refetchIntervalInBackground: true,
    retry: 2,
    meta: { errorToast: false },
  } as const
}

export function useImageJob(id: string | null) {
  const client = useQueryClient()
  return useQuery(imageJobQueryOptions(id, client))
}

/** Running and recently finished jobs (so a reloaded page restores its ghost nodes). */
export function useActiveImageJobs(enabled: boolean) {
  return useQuery({
    queryKey: imageKeys.activeJobs(),
    queryFn: ({ signal }) => listActiveImageJobs({ signal }),
    enabled,
    staleTime: 5000,
    meta: { errorToast: false },
  })
}

/** Cancels a queued job. A running job answers `IMAGE_ALREADY_RUNNING` (the caller explains). */
export function useCancelImageJob() {
  const client = useQueryClient()
  return useMutation({
    mutationFn: (id: string) => cancelImageJob(id),
    meta: { errorToast: false },
    onSuccess: (job) => {
      client.setQueryData(imageKeys.job(job.id), job)
      void client.invalidateQueries({ queryKey: imageKeys.activeJobs() })
    },
  })
}
