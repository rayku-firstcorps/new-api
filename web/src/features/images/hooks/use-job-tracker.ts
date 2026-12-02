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
import { useQueries, useQueryClient } from '@tanstack/react-query'
import { useCallback, useEffect, useMemo, useRef, useState } from 'react'

import { trackImageFinished } from '../lib/image-analytics'
import { restorableJobs, visibleJobIds } from '../lib/image-job-ui'
import { isTerminal } from '../lib/images'
import type { ImageJob } from '../types'
import { imageJobQueryOptions, useActiveImageJobs } from './use-image-jobs'
import { useRefreshQuota } from './use-refresh-quota'

export type TrackedJob = {
  id: string
  /** `undefined` until the first poll answers. */
  job: ImageJob | undefined
  /** The poll failed (after its retries): the status is unknown, not "failed". */
  unreachable: boolean
}

/**
 * The jobs this page shows: the ones submitted here plus, after a reload, the server's queued and
 * running ones (`?active=1`). Each is polled through the shared job query (2-5 s, slower while the
 * tab is hidden). "Dismiss" only hides a job from this list: a running request keeps going on the
 * server and its result is still saved and billed. Ids and prompts stay in memory.
 *
 * While a visible job is unfinished the browser warns before the page is closed, and when one
 * finishes the wallet balance is refreshed once.
 */
export function useJobTracker(args: { signedIn: boolean }) {
  const client = useQueryClient()
  const refreshQuota = useRefreshQuota()
  const [tracked, setTracked] = useState<string[]>([])
  const [dismissed, setDismissed] = useState<ReadonlySet<string>>(new Set())
  const active = useActiveImageJobs(args.signedIn)
  const activeJobs = active.data

  // Restores in-flight jobs after a reload (and from another tab) once the list answers.
  useEffect(() => {
    if (!activeJobs) return
    const missing = restorableJobs(activeJobs, tracked, dismissed)
    if (missing.length === 0) return
    setTracked((ids) => [
      ...ids,
      ...missing.map((job) => job.id).filter((id) => !ids.includes(id)),
    ])
  }, [activeJobs, tracked, dismissed])

  const ids = useMemo(
    () => visibleJobIds(tracked, dismissed),
    [tracked, dismissed]
  )
  const results = useQueries({
    queries: ids.map((id) => imageJobQueryOptions(id, client)),
  })

  const jobs: TrackedJob[] = ids.map((id, index) => ({
    id,
    job: results[index]?.data,
    unreachable: results[index]?.isError ?? false,
  }))

  const unfinished = jobs.some(
    (j) => j.job !== undefined && !isTerminal(j.job.status)
  )
  useEffect(() => {
    if (!unfinished) return
    const warn = (event: BeforeUnloadEvent) => event.preventDefault()
    window.addEventListener('beforeunload', warn)
    return () => window.removeEventListener('beforeunload', warn)
  }, [unfinished])

  const settled = useRef(new Set<string>())
  const finishedKey = jobs
    .filter((j) => j.job !== undefined && isTerminal(j.job.status))
    .map((j) => j.id)
    .join(',')
  useEffect(() => {
    let fresh = false
    for (const id of finishedKey ? finishedKey.split(',') : []) {
      if (settled.current.has(id)) continue
      settled.current.add(id)
      fresh = true
    }
    if (fresh) void refreshQuota()
  }, [finishedKey, refreshQuota])

  // Only requests this page submitted count as outcomes: a job restored after a reload or from
  // another tab was already reported where it was made.
  const submittedHere = useRef(new Set<string>())
  const reported = useRef(new Set<string>())
  const latestJobs = useRef(jobs)
  useEffect(() => {
    latestJobs.current = jobs
  })
  useEffect(() => {
    for (const id of finishedKey ? finishedKey.split(',') : []) {
      if (reported.current.has(id) || !submittedHere.current.has(id)) continue
      const job = latestJobs.current.find((entry) => entry.id === id)?.job
      if (!job) continue
      reported.current.add(id)
      trackImageFinished(job)
    }
  }, [finishedKey])

  const track = useCallback((id: string) => {
    submittedHere.current.add(id)
    setTracked((list) => (list.includes(id) ? list : [...list, id]))
  }, [])
  const dismiss = useCallback((id: string) => {
    setDismissed((set) => new Set(set).add(id))
  }, [])

  return { jobs, track, dismiss, unfinished }
}
