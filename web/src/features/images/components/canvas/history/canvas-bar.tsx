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
import { History, Plus } from 'lucide-react'
import { useEffect, useRef } from 'react'
import { useTranslation } from 'react-i18next'

import { Button } from '@/components/ui/button'

import { CANVAS_VIEWPORT_ID, IMAGE_CANVASES_MAX } from '../../../constants'
import { canvasDisplayName } from '../../../lib/image-canvases'
import { CanvasNameField } from './canvas-name-field'

/** How long focus waits for the nodes of a canvas before it settles on the canvas name. */
const FOCUS_FALLBACK_MS = 1500
const VIEWPORT_SELECTOR = `#${CANVAS_VIEWPORT_ID}`

export type CanvasBarProps = {
  /** `null` = untitled. */
  name: string | null
  /** The shown canvas, for naming it. */
  canvasId: string
  version: number
  /** A new canvas was just started: the name is an input until it is named or skipped. */
  naming: boolean
  onNamingDone: () => void
  busy: boolean
  /** The canvas limit is reached: New canvas is disabled and says why. */
  atLimit: boolean
  onHistory: () => void
  onNew: () => void
  /** Said to screen readers after a canvas was opened or started. */
  announcement: string
  /** Changes whenever a canvas was opened or started; focus then moves to the canvas. */
  focusTick: number
  /** The canvas content is on screen (not loading, not failed). */
  ready: boolean
  /** A modal (History) is open: focus waits until it has closed. */
  blocked: boolean
  /** The canvas has no images (there will be no viewport to focus). */
  empty: boolean
  /** Changes when nodes appear or disappear, so a waiting focus request is retried. */
  contentKey: number
  /** Unfinished requests that will put their images on another canvas. */
  elsewhere: number
  /** Another tab opened a different canvas. */
  moved: { name: string | null } | null
  onSwitchMoved: () => void
  onDismissMoved: () => void
}

/**
 * The canvas title row: the canvas name (a button that opens History, or the inline name field
 * right after New canvas), History, and New canvas. New canvas is disabled while busy and at the
 * canvas limit. The canvas name is only ever rendered as text.
 */
export function CanvasBar(props: CanvasBarProps) {
  const { t } = useTranslation()
  const nameButton = useRef<HTMLButtonElement>(null)
  const handledTick = useRef(0)
  const name = canvasDisplayName(props.name, t('Untitled canvas'))

  // After a canvas was opened or started, focus the canvas. Its nodes may still be loading: wait
  // for the viewport, and fall back to this name when the canvas is empty or never fills.
  const { focusTick, ready, blocked, empty, contentKey, naming } = props
  useEffect(() => {
    if (focusTick === 0 || handledTick.current === focusTick) return
    if (naming) {
      // The name field takes focus after New canvas; the canvas must not fight it.
      handledTick.current = focusTick
      return
    }
    if (!ready || blocked) return
    const focusNow = () => {
      handledTick.current = focusTick
      const viewport = document.querySelector<HTMLElement>(VIEWPORT_SELECTOR)
      ;(viewport ?? nameButton.current)?.focus({ preventScroll: true })
    }
    const waiting =
      !empty && document.querySelector<HTMLElement>(VIEWPORT_SELECTOR) === null
    if (waiting) {
      const timer = window.setTimeout(focusNow, FOCUS_FALLBACK_MS)
      return () => window.clearTimeout(timer)
    }
    const frame = window.requestAnimationFrame(focusNow)
    return () => window.cancelAnimationFrame(frame)
  }, [focusTick, ready, blocked, empty, contentKey, naming])

  return (
    <div className='border-b'>
      <div className='flex flex-wrap items-center justify-between gap-x-3 gap-y-2 px-3 py-2'>
        {props.naming ? (
          <CanvasNameField
            canvasId={props.canvasId}
            version={props.version}
            onDone={(reason) => {
              props.onNamingDone()
              if (reason === 'blurred') return
              window.requestAnimationFrame(() => nameButton.current?.focus())
            }}
          />
        ) : (
          <Button
            ref={nameButton}
            type='button'
            variant='ghost'
            size='sm'
            className='-ml-2 max-w-full min-w-0 justify-start'
            aria-haspopup='dialog'
            aria-label={t('Canvas: {{name}}. Open history', { name })}
            title={name}
            onClick={props.onHistory}
          >
            <span className='truncate text-sm font-semibold'>{name}</span>
          </Button>
        )}
        <div className='flex flex-wrap items-center gap-2'>
          <Button
            type='button'
            variant='outline'
            size='sm'
            aria-haspopup='dialog'
            onClick={props.onHistory}
          >
            <History aria-hidden='true' />
            {t('History')}
          </Button>
          <Button
            type='button'
            variant='outline'
            size='sm'
            disabled={props.busy || props.atLimit}
            title={
              props.atLimit
                ? t(
                    'You have reached the limit of {{count}} canvases. Delete one to start a new one.',
                    { count: IMAGE_CANVASES_MAX }
                  )
                : undefined
            }
            onClick={props.onNew}
          >
            <Plus aria-hidden='true' />
            {t('New canvas')}
          </Button>
        </div>
      </div>
      {props.elsewhere > 0 && (
        <p className='text-muted-foreground px-3 pb-2 text-xs'>
          {t('Requests in progress on other canvases: {{count}}', {
            count: props.elsewhere,
          })}
        </p>
      )}
      {props.moved && (
        <div
          role='group'
          aria-label={t('Canvas changed in another tab')}
          className='bg-primary/10 flex flex-wrap items-center justify-between gap-x-3 gap-y-2 border-t px-3 py-2 text-sm'
        >
          <p className='min-w-0'>
            {t('Another tab opened "{{name}}".', {
              name: canvasDisplayName(props.moved.name, t('Untitled canvas')),
            })}
          </p>
          <div className='flex items-center gap-2'>
            <Button
              type='button'
              size='sm'
              disabled={props.busy}
              onClick={props.onSwitchMoved}
            >
              {t('Switch')}
            </Button>
            <Button
              type='button'
              variant='ghost'
              size='sm'
              onClick={props.onDismissMoved}
            >
              {t('Dismiss notice')}
            </Button>
          </div>
        </div>
      )}
      <p role='status' className='sr-only'>
        {props.announcement}
      </p>
    </div>
  )
}
