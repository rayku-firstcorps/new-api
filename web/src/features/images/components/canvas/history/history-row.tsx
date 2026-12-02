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
import { Check, Ellipsis, ImageIcon, Pencil, Trash2, X } from 'lucide-react'
import {
  useId,
  useRef,
  useState,
  type FormEvent,
  type KeyboardEvent,
} from 'react'
import { useTranslation } from 'react-i18next'

import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu'
import { Input } from '@/components/ui/input'
import { toIntlLocale } from '@/i18n/languages'
import { formatNumber, formatTimestampRelative } from '@/lib/format'

import { canvasConflictOf } from '../../../lib/errors'
import {
  canvasDisplayName,
  validateCanvasName,
  type CanvasSummary,
} from '../../../lib/image-canvases'
import type { GeneratedImage } from '../../../types'
import { SafeImage } from '../../shared/safe-image'
import {
  renameProblemOf,
  renameProblemText,
  type RenameProblem,
} from './rename-problem'

export type HistoryRowProps = {
  canvas: CanvasSummary
  current: boolean
  /** The cover image (the most recently added member), when it could be loaded. */
  cover: GeneratedImage | undefined
  hosts: readonly string[]
  /** Opening or another switch is running. */
  busy: boolean
  onOpen: (id: string) => void
  onDelete: (canvas: CanvasSummary) => void
  /** Saves a name (`null` = untitled) against the version the row knows. Throws when it fails. */
  onRename: (id: string, name: string | null, version: number) => Promise<void>
  /** Said to screen readers. */
  onAnnounce: (text: string) => void
}

/** One canvas in History: cover, name, size, age, and its Open / Rename / Delete menu. */
export function HistoryRow(props: HistoryRowProps) {
  const { t, i18n } = useTranslation()
  const locale = toIntlLocale(i18n.resolvedLanguage || i18n.language)
  const { canvas } = props
  const name = canvasDisplayName(canvas.name, t('Untitled canvas'))
  const menuTrigger = useRef<HTMLButtonElement>(null)
  const errorId = useId()

  const [editing, setEditing] = useState(false)
  const [value, setValue] = useState('')
  const [saving, setSaving] = useState(false)
  const [problem, setProblem] = useState<RenameProblem | null>(null)
  // The version the server last reported; a lost race raises it so the next save can win.
  const [seenVersion, setSeenVersion] = useState(0)

  const startRename = () => {
    setValue(canvas.name ?? '')
    setProblem(null)
    setEditing(true)
  }
  const stopRename = () => {
    setEditing(false)
    setProblem(null)
    window.requestAnimationFrame(() => menuTrigger.current?.focus())
  }

  const submit = async (event: FormEvent) => {
    event.preventDefault()
    if (saving) return
    const checked = validateCanvasName(value)
    if (!checked.ok) {
      setProblem(checked.code)
      return
    }
    if (checked.name === canvas.name && seenVersion === 0) {
      stopRename()
      return
    }
    setSaving(true)
    try {
      await props.onRename(
        canvas.id,
        checked.name,
        Math.max(canvas.version, seenVersion)
      )
      props.onAnnounce(
        t('Renamed to "{{name}}".', {
          name: canvasDisplayName(checked.name, t('Untitled canvas')),
        })
      )
      setSeenVersion(0)
      stopRename()
    } catch (error) {
      const latest = canvasConflictOf(error)
      if (latest) {
        // Someone renamed it meanwhile: show their name and let the viewer decide.
        setValue(latest.name ?? '')
        setSeenVersion(latest.version)
        setProblem('stale')
      } else {
        setProblem(renameProblemOf(error))
      }
    } finally {
      setSaving(false)
    }
  }

  const onKeyDown = (event: KeyboardEvent<HTMLInputElement>) => {
    if (event.key !== 'Escape') return
    // Escape cancels the rename; it must not also close the History panel.
    event.stopPropagation()
    stopRename()
  }

  const problemText = problem ? renameProblemText(problem, t) : null

  const updated = formatTimestampRelative(
    Math.floor(Date.parse(canvas.updatedAt) / 1000),
    'seconds',
    locale
  )
  const count = t('{{count}} images', {
    count: formatNumber(canvas.itemCount, locale),
  })

  return (
    <li className='hover:bg-muted/40 flex items-start gap-2 rounded-lg border p-2'>
      {editing ? (
        <form
          onSubmit={(e) => void submit(e)}
          className='flex min-w-0 flex-1 flex-col gap-1.5'
        >
          <div className='flex items-center gap-1.5'>
            <Input
              autoFocus
              value={value}
              disabled={saving}
              aria-label={t('Canvas name')}
              aria-invalid={problem !== null}
              aria-describedby={problem ? errorId : undefined}
              placeholder={t('Untitled canvas')}
              autoComplete='off'
              onChange={(e) => {
                setValue(e.target.value)
                if (problem && problem !== 'stale') setProblem(null)
              }}
              onKeyDown={onKeyDown}
            />
            <Button
              type='submit'
              variant='ghost'
              size='icon-sm'
              disabled={saving}
              aria-label={t('Save name')}
            >
              <Check aria-hidden='true' />
            </Button>
            <Button
              type='button'
              variant='ghost'
              size='icon-sm'
              aria-label={t('Cancel renaming')}
              onClick={stopRename}
            >
              <X aria-hidden='true' />
            </Button>
          </div>
          {problemText && (
            <p id={errorId} role='alert' className='text-destructive text-xs'>
              {problemText}
            </p>
          )}
        </form>
      ) : (
        <>
          <button
            type='button'
            disabled={props.busy}
            aria-current={props.current ? 'true' : undefined}
            aria-label={t('Open canvas {{name}}, {{count}} images', {
              name,
              count: canvas.itemCount,
            })}
            onClick={() => props.onOpen(canvas.id)}
            className='focus-visible:ring-ring/60 flex min-w-0 flex-1 items-center gap-3 rounded-md text-start outline-none focus-visible:ring-2 disabled:opacity-60'
          >
            <span className='bg-muted text-muted-foreground relative flex size-14 shrink-0 items-center justify-center overflow-hidden rounded-md'>
              {props.cover ? (
                <SafeImage
                  src={props.cover.thumbUrl}
                  hosts={props.hosts}
                  alt=''
                  width={props.cover.width}
                  height={props.cover.height}
                />
              ) : (
                <ImageIcon aria-hidden='true' className='size-5' />
              )}
            </span>
            <span className='flex min-w-0 flex-col gap-0.5'>
              <span className='flex min-w-0 items-center gap-2'>
                <span className='truncate text-sm font-medium' title={name}>
                  {name}
                </span>
                {props.current && (
                  <Badge variant='secondary' className='shrink-0'>
                    {t('Current')}
                  </Badge>
                )}
              </span>
              <span className='text-muted-foreground text-xs'>
                {count} · <time dateTime={canvas.updatedAt}>{updated}</time>
              </span>
            </span>
          </button>
          <DropdownMenu>
            <DropdownMenuTrigger
              ref={menuTrigger}
              render={<Button type='button' variant='ghost' size='icon-sm' />}
              aria-label={t('Actions for {{name}}', { name })}
            >
              <Ellipsis aria-hidden='true' />
            </DropdownMenuTrigger>
            <DropdownMenuContent align='end' className='w-44'>
              {!props.current && (
                <DropdownMenuItem
                  disabled={props.busy}
                  onClick={() => props.onOpen(canvas.id)}
                >
                  <ImageIcon aria-hidden='true' />
                  {t('Open')}
                </DropdownMenuItem>
              )}
              <DropdownMenuItem onClick={startRename}>
                <Pencil aria-hidden='true' />
                {t('Rename')}
              </DropdownMenuItem>
              <DropdownMenuItem
                variant='destructive'
                onClick={() => props.onDelete(canvas)}
              >
                <Trash2 aria-hidden='true' />
                {t('Delete')}
              </DropdownMenuItem>
            </DropdownMenuContent>
          </DropdownMenu>
        </>
      )}
    </li>
  )
}
