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

import { useJobControls } from '../../hooks/use-job-controls'
import type { TrackedJob } from '../../hooks/use-job-tracker'
import type { ImageJob } from '../../types'
import { JobCard } from './job-card'

export type JobListProps = {
  jobs: readonly TrackedJob[]
  onDismiss: (id: string) => void
  onRetry: (job: ImageJob) => void
  onEditPrompt: (job: ImageJob) => void
}

/**
 * The requests of this page, newest first. Cancel is only offered for a queued request; if the
 * request started in the meantime the server answers `IMAGE_ALREADY_RUNNING` and the card switches
 * to "Stop waiting" with its explanation (`useJobControls`). Toasts never repeat the prompt.
 */
export function JobList(props: JobListProps) {
  const { t } = useTranslation()
  const controls = useJobControls(props.onDismiss)
  if (props.jobs.length === 0) return null

  const onDismiss = (id: string) => {
    const entry = props.jobs.find((j) => j.id === id)
    controls.stopWaiting({ id, status: entry?.job?.status ?? 'queued' })
  }

  return (
    <section aria-label={t('Requests')} className='space-y-2'>
      <ul className='space-y-2'>
        {[...props.jobs].reverse().map((entry) => (
          <JobCard
            key={entry.id}
            entry={entry}
            canceling={controls.cancelingId === entry.id}
            onCancel={controls.cancelJob}
            onDismiss={onDismiss}
            onRetry={props.onRetry}
            onEditPrompt={props.onEditPrompt}
          />
        ))}
      </ul>
    </section>
  )
}
