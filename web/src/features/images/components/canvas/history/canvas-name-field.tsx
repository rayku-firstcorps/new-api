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
import { useQueryClient } from '@tanstack/react-query'
import { useEffect, useId, useRef, useState, type FormEvent } from 'react'
import { useTranslation } from 'react-i18next'
import { toast } from 'sonner'

import { Input } from '@/components/ui/input'

import { imageKeys } from '../../../hooks/query-keys'
import { useCanvasMutations } from '../../../hooks/use-canvases'
import { canvasConflictOf } from '../../../lib/errors'
import {
  validateCanvasName,
  type CanvasSummary,
} from '../../../lib/image-canvases'
import {
  renameProblemOf,
  renameProblemText,
  type RenameProblem,
} from './rename-problem'

export type CanvasNameFieldProps = {
  canvasId: string
  /** The version the page knows; a lost race raises it so the next save can win. */
  version: number
  /** Why it ended: a saved name, Escape, or leaving the field empty / moving away. */
  onDone: (reason: 'saved' | 'kept' | 'blurred') => void
}

/**
 * The inline "Name this canvas" field shown in the toolbar right after a new canvas was made.
 * Enter (or leaving the field with text) renames it; Escape or leaving it empty keeps "Untitled
 * canvas". The name shows at once and is rolled back if the server refuses it.
 */
export function CanvasNameField(props: CanvasNameFieldProps) {
  const { t } = useTranslation()
  const client = useQueryClient()
  const { mutateAsync: renameAsync } = useCanvasMutations().rename
  const errorId = useId()
  const input = useRef<HTMLInputElement>(null)
  const finished = useRef(false)
  const focused = useRef(false)
  const inFlight = useRef(false)
  const [value, setValue] = useState('')
  const [saving, setSaving] = useState(false)
  const [problem, setProblem] = useState<RenameProblem | null>(null)
  const [seenVersion, setSeenVersion] = useState(0)

  // History may still be closing when this mounts: take focus once it has let go.
  useEffect(() => {
    const frame = window.requestAnimationFrame(() => input.current?.focus())
    return () => window.cancelAnimationFrame(frame)
  }, [])

  const showName = (name: string | null) => {
    const patch = (canvas: CanvasSummary | undefined) =>
      canvas ? { ...canvas, name } : canvas
    client.setQueryData<CanvasSummary>(imageKeys.activeCanvas(), patch)
    client.setQueryData<CanvasSummary>(imageKeys.canvas(props.canvasId), patch)
  }

  const finish = (reason: 'saved' | 'kept' | 'blurred') => {
    finished.current = true
    props.onDone(reason)
  }

  const save = async (reason: 'saved' | 'blurred') => {
    if (finished.current || inFlight.current) return
    const checked = validateCanvasName(value)
    if (!checked.ok) {
      setProblem(checked.code)
      return
    }
    if (checked.name === null) {
      finish(reason === 'saved' ? 'kept' : 'blurred')
      return
    }
    const previous = client.getQueryData<CanvasSummary>(
      imageKeys.activeCanvas()
    )
    inFlight.current = true
    setSaving(true)
    showName(checked.name)
    try {
      await renameAsync({
        id: props.canvasId,
        name: checked.name,
        version: Math.max(props.version, seenVersion),
      })
      finish(reason)
    } catch (error) {
      showName(previous?.name ?? null)
      const latest = canvasConflictOf(error)
      if (latest) {
        setValue(latest.name ?? '')
        setSeenVersion(latest.version)
        setProblem('stale')
        return
      }
      setProblem(renameProblemOf(error))
      toast.error(t("Couldn't rename the canvas. Try again."))
    } finally {
      inFlight.current = false
      setSaving(false)
    }
  }

  const onSubmit = (event: FormEvent) => {
    event.preventDefault()
    void save('saved')
  }

  return (
    <form onSubmit={onSubmit} className='-ml-2 flex min-w-0 flex-col gap-1'>
      <Input
        ref={input}
        value={value}
        disabled={saving}
        aria-label={t('Name this canvas')}
        aria-invalid={problem !== null}
        aria-describedby={problem ? errorId : undefined}
        placeholder={t('Untitled canvas')}
        autoComplete='off'
        className='h-8 w-56 max-w-full'
        onFocus={() => {
          focused.current = true
        }}
        onChange={(e) => {
          setValue(e.target.value)
          if (problem && problem !== 'stale') setProblem(null)
        }}
        onKeyDown={(e) => {
          if (e.key !== 'Escape') return
          // Escape only cancels the naming.
          e.stopPropagation()
          finish('kept')
        }}
        onBlur={() => {
          if (focused.current) void save('blurred')
        }}
      />
      {problem && (
        <p id={errorId} role='alert' className='text-destructive text-xs'>
          {renameProblemText(problem, t)}
        </p>
      )}
    </form>
  )
}
