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
import { Link } from '@tanstack/react-router'
import { CheckCircle2, CircleAlert, Clock, Loader2 } from 'lucide-react'
import { useTranslation } from 'react-i18next'

import { Button } from '@/components/ui/button'
import { formatQuotaWithCurrency } from '@/lib/currency'

import type { TrackedJob } from '../../hooks/use-job-tracker'
import { cancelModeOf, failureActions } from '../../lib/image-job-ui'
import { isTerminal, jobProgressKey } from '../../lib/images'
import type { ImageJob } from '../../types'
import { failureCopy } from './failure-copy'

export type JobCardProps = {
  entry: TrackedJob
  /** True while a cancel request of this job is in flight. */
  canceling: boolean
  onCancel: (id: string) => void
  /** Hide the job; a running request keeps going on the server. */
  onDismiss: (id: string) => void
  onRetry: (job: ImageJob) => void
  onEditPrompt: (job: ImageJob) => void
}

function StatusLine(props: {
  job: ImageJob | undefined
  unreachable: boolean
}) {
  const { t } = useTranslation()
  const job = props.job
  if (!job) {
    return props.unreachable ? (
      <>
        <CircleAlert className='size-4 shrink-0' aria-hidden='true' />
        {t("Can't check this request right now.")}
      </>
    ) : (
      <>
        <Loader2
          className='size-4 shrink-0 motion-safe:animate-spin'
          aria-hidden='true'
        />
        {t('Starting...')}
      </>
    )
  }
  const key = jobProgressKey(job)
  if (key === 'queued') {
    return (
      <>
        <Clock className='size-4 shrink-0' aria-hidden='true' />
        {t('Waiting in the queue')}
      </>
    )
  }
  if (key === 'running') {
    return (
      <>
        <Loader2
          className='size-4 shrink-0 motion-safe:animate-spin'
          aria-hidden='true'
        />
        {t('Generating...')}
      </>
    )
  }
  if (key === 'succeeded' || key === 'partial') {
    return (
      <>
        <CheckCircle2 className='size-4 shrink-0' aria-hidden='true' />
        {key === 'partial'
          ? t('{{done}} of {{total}} images saved', {
              done: job.resultRefs.length,
              total: job.count,
            })
          : t('Done. Saved to My images.')}
      </>
    )
  }
  if (key === 'canceled') {
    return (
      <>
        <CircleAlert className='size-4 shrink-0' aria-hidden='true' />
        {t('Canceled')}
      </>
    )
  }
  return (
    <>
      <CircleAlert className='size-4 shrink-0' aria-hidden='true' />
      {t('Failed')}
    </>
  )
}

/**
 * One request in progress or just finished. The status line is a polite live region, so a screen
 * reader hears "Generating..." and then the outcome. A queued request can really be canceled; for
 * a running one the button only stops waiting, because the upstream call cannot be aborted: the
 * result is still saved and billed, and the card says so. The prompt is shown as plain text.
 */
export function JobCard(props: JobCardProps) {
  const { t } = useTranslation()
  const { entry } = props
  const job = entry.job
  const mode = cancelModeOf(job)
  const failed = job?.status === 'failed'
  const actions =
    failed && job ? failureActions(job.failureReason ?? 'upstream_error') : null
  const done = job !== undefined && isTerminal(job.status)
  const firstRef = job?.resultRefs[0]
  const noteId = `job-note-${entry.id}`

  return (
    <li className='bg-card space-y-2 rounded-lg border p-3 text-sm'>
      <p role='status' className='flex items-center gap-2 font-medium'>
        <StatusLine job={job} unreachable={entry.unreachable} />
      </p>

      {job && job.prompt !== '' && (
        <p className='text-muted-foreground line-clamp-2 break-words'>
          {job.prompt}
        </p>
      )}
      {job && (
        <p className='text-muted-foreground text-xs'>
          {[job.model, job.size, job.quality].filter(Boolean).join(' · ')}
          {job.count > 1 ? ` · ×${job.count}` : ''}
        </p>
      )}

      {failed && job && (
        <p className='text-destructive text-xs'>
          {failureCopy(t, job.failureReason)}
        </p>
      )}

      {job?.status === 'succeeded' && (
        <p className='text-muted-foreground text-xs'>
          {t('Cost')}:{' '}
          {job.quota === null ? '—' : formatQuotaWithCurrency(job.quota)}
        </p>
      )}

      {mode === 'stop_waiting' && (
        <p id={noteId} className='text-muted-foreground text-xs'>
          {t(
            'This request cannot be stopped once it has started. The result is still saved to My images and billed.'
          )}
        </p>
      )}

      <div className='flex flex-wrap items-center gap-2'>
        {mode === 'cancel' && (
          <Button
            type='button'
            size='sm'
            variant='outline'
            disabled={props.canceling}
            onClick={() => props.onCancel(entry.id)}
          >
            {t('Cancel')}
          </Button>
        )}
        {mode === 'stop_waiting' && (
          <Button
            type='button'
            size='sm'
            variant='outline'
            aria-describedby={noteId}
            onClick={() => props.onDismiss(entry.id)}
          >
            {t('Stop waiting')}
          </Button>
        )}
        {actions?.retry && job && job.prompt !== '' && (
          <Button type='button' size='sm' onClick={() => props.onRetry(job)}>
            {t('Try again')}
          </Button>
        )}
        {actions?.editPrompt && job && job.prompt !== '' && (
          <Button
            type='button'
            size='sm'
            variant='outline'
            onClick={() => props.onEditPrompt(job)}
          >
            {t('Edit prompt')}
          </Button>
        )}
        {actions?.addCredits && (
          <Button size='sm' render={<Link to='/wallet' />}>
            {t('Add credits')}
          </Button>
        )}
        {actions?.checkUsage && (
          <Button
            size='sm'
            variant='outline'
            render={<Link to='/usage-logs' />}
          >
            {t('Check usage log')}
          </Button>
        )}
        {job?.status === 'succeeded' && firstRef && (
          <Button
            size='sm'
            variant='outline'
            render={
              <Link
                to='/images/gallery'
                search={{ tab: 'mine', image: firstRef }}
              />
            }
          >
            {t('View in gallery')}
          </Button>
        )}
        {(done || entry.unreachable) && (
          <Button
            type='button'
            size='sm'
            variant='ghost'
            onClick={() => props.onDismiss(entry.id)}
          >
            {t('Dismiss')}
          </Button>
        )}
      </div>
    </li>
  )
}
