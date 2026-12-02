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
import { TriangleAlert } from 'lucide-react'
import { memo, useEffect, useState } from 'react'
import { useTranslation } from 'react-i18next'

import { Button } from '@/components/ui/button'
import { cn } from '@/lib/utils'

import { formatElapsed, promptSnippet } from '../../lib/image-gallery'
import { NODE_H, NODE_W, type GhostGraphNode } from '../../lib/image-graph'
import { cancelModeOf, failureActions } from '../../lib/image-job-ui'
import type { ImageJob } from '../../types'
import { failureCopy } from '../jobs/failure-copy'

/** What a request node can do; stable so the memoised nodes keep still. */
export type GhostActions = {
  /** Jobs whose polling gave up: "Still working..." and `Check again`. */
  stalledIds: ReadonlySet<string>
  /** Cancel a queued request; stop waiting for a running one (it is still saved and billed). */
  onCancel: (job: ImageJob) => void
  onRetry: (job: ImageJob) => void
  onCheck: (jobId: string) => void
  /** Failed request: put its settings back in the composer. */
  onEditPrompt: (job: ImageJob) => void
  onDismiss: (jobId: string) => void
}

export type GhostNodeProps = {
  node: GhostGraphNode
  x: number
  y: number
  actions: GhostActions
  /** A link is being made: request nodes cannot be linked and fade back. */
  dimmed?: boolean
}

const LINK_BUTTON = 'h-5 px-1.5 text-xs'

/** Seconds clock of one pending node (only mounted while it is pending). */
function Elapsed(props: { createdAt: string }) {
  const { t } = useTranslation()
  const [now, setNow] = useState(() => Date.now())
  useEffect(() => {
    const id = window.setInterval(() => setNow(Date.now()), 1000)
    return () => window.clearInterval(id)
  }, [])
  const start = Date.parse(props.createdAt)
  const ms = Number.isFinite(start) ? now - start : 0
  return (
    <span className='text-muted-foreground text-xs tabular-nums'>
      {t('{{time}} elapsed', { time: formatElapsed(ms) })}
    </span>
  )
}

/**
 * A pending or failed request as a node (dashed frame) hanging off its source image, so the tree
 * visibly grows while a request runs, and the finished image replaces it in place. Pending: the
 * status, elapsed seconds, `Cancel` for a queued request, `Stop waiting` for a running one (the
 * upstream call cannot be aborted: the result is still saved and billed) and `Check again` when
 * polling gave up. Failed: the reason, and the actions that make sense for it (a request that may
 * have been billed points at the usage log instead of inviting a second charge). Never dragged;
 * it sits where the automatic layout puts it. The prompt is a text node only.
 */
export const GhostNode = memo(function GhostNode(props: GhostNodeProps) {
  const { t } = useTranslation()
  const { job } = props.node
  const failed = job.status === 'failed'
  const stalled = !failed && props.actions.stalledIds.has(job.id)
  const mode = cancelModeOf(job)
  const title = promptSnippet(job.prompt, 60) || t('Image request')
  const reason = failed ? failureCopy(t, job.failureReason) : null
  const actions = failed
    ? failureActions(job.failureReason ?? 'upstream_error')
    : null

  let status = t('Generating...')
  if (job.status === 'queued') status = t('Waiting in the queue')
  else if (job.sourceRef !== null) status = t('Editing...')
  if (stalled) status = t('Still working...')
  if (failed) status = t('Failed')

  return (
    <div
      role='group'
      data-canvas-interactive=''
      data-job-id={job.id}
      aria-busy={failed ? undefined : true}
      aria-label={
        failed
          ? t('Failed: {{title}}', { title })
          : t('{{status}} {{title}}', { status, title })
      }
      style={{
        width: NODE_W,
        height: NODE_H,
        transform: `translate(${props.x}px, ${props.y}px)`,
      }}
      className={cn(
        'bg-card/80 absolute top-0 left-0 flex flex-col justify-center gap-1 overflow-hidden rounded-xl border border-dashed px-3 transition-opacity duration-150 motion-reduce:transition-none',
        failed ? 'border-destructive/60' : 'border-foreground/30',
        props.dimmed && 'opacity-40'
      )}
    >
      <p className='flex items-center gap-1.5 text-sm font-medium'>
        {failed && (
          <TriangleAlert
            aria-hidden='true'
            className='text-destructive size-3.5 shrink-0'
          />
        )}
        <span
          role='status'
          className={cn(!failed && 'motion-safe:animate-pulse')}
        >
          {status}
        </span>
      </p>
      {failed && reason !== null && actions !== null ? (
        <>
          <p
            title={reason}
            className='text-muted-foreground line-clamp-2 text-xs leading-snug'
          >
            {reason}
          </p>
          <div className='-ml-1.5 flex flex-wrap items-center'>
            {actions.addCredits && (
              <Button
                variant='link'
                size='xs'
                className={LINK_BUTTON}
                render={<Link to='/wallet' />}
              >
                {t('Add credits')}
              </Button>
            )}
            {actions.retry && job.prompt !== '' && (
              <Button
                type='button'
                variant='ghost'
                size='xs'
                className={LINK_BUTTON}
                aria-label={t('Try again: {{title}}', { title })}
                onClick={() => props.actions.onRetry(job)}
              >
                {t('Try again')}
              </Button>
            )}
            {actions.editPrompt && job.prompt !== '' && (
              <Button
                type='button'
                variant='ghost'
                size='xs'
                className={LINK_BUTTON}
                aria-label={t('Edit prompt: {{title}}', { title })}
                onClick={() => props.actions.onEditPrompt(job)}
              >
                {t('Edit prompt')}
              </Button>
            )}
            {actions.checkUsage && (
              <Button
                variant='link'
                size='xs'
                className={LINK_BUTTON}
                render={<Link to='/usage-logs' />}
              >
                {t('Check usage log')}
              </Button>
            )}
            <Button
              type='button'
              variant='ghost'
              size='xs'
              className={cn(LINK_BUTTON, 'text-muted-foreground')}
              aria-label={t('Dismiss failed request: {{title}}', { title })}
              onClick={() => props.actions.onDismiss(job.id)}
            >
              {t('Dismiss')}
            </Button>
          </div>
        </>
      ) : (
        <>
          <div className='flex items-center justify-between gap-2'>
            <Elapsed createdAt={job.createdAt} />
            <span className='-mr-1.5 flex items-center'>
              {stalled && (
                <Button
                  type='button'
                  variant='ghost'
                  size='xs'
                  className={LINK_BUTTON}
                  aria-label={t('Check again: {{title}}', { title })}
                  onClick={() => props.actions.onCheck(job.id)}
                >
                  {t('Check again')}
                </Button>
              )}
              {mode !== null && (
                <Button
                  type='button'
                  variant='ghost'
                  size='xs'
                  className={cn(LINK_BUTTON, 'text-muted-foreground')}
                  aria-label={
                    mode === 'cancel'
                      ? t('Cancel request: {{title}}', { title })
                      : t('Stop waiting for: {{title}}', { title })
                  }
                  onClick={() => props.actions.onCancel(job)}
                >
                  {mode === 'cancel' ? t('Cancel') : t('Stop waiting')}
                </Button>
              )}
            </span>
          </div>
          <p className='text-muted-foreground line-clamp-1 text-xs [overflow-wrap:anywhere]'>
            {title}
          </p>
        </>
      )}
    </div>
  )
})
