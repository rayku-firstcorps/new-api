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
import { useLayoutEffect, useRef } from 'react'
import { useTranslation } from 'react-i18next'

import { Textarea } from '@/components/ui/textarea'
import { toIntlLocale } from '@/i18n/languages'
import { formatNumber } from '@/lib/format'

import {
  autoGrowHeight,
  COMPOSER_FIELD_ATTR,
  counterState,
} from '../../lib/image-composer'
import { promptLength, type ImageParamError } from '../../lib/images'

export type PromptFieldProps = {
  value: string
  onChange: (value: string) => void
  /** Ctrl / Cmd + Enter. */
  onSubmit: () => void
  maxChars: number
  disabled: boolean
  error: ImageParamError | undefined
}

/**
 * The prompt box: grows with its content (2 to 6 lines, then scrolls), submits with Ctrl / Cmd +
 * Enter and shows a character count from 80% of the limit. The prompt is plain text and only
 * lives in this field's state: it is never put in a URL or in storage.
 */
export function PromptField(props: PromptFieldProps) {
  const { t, i18n } = useTranslation()
  const locale = toIntlLocale(i18n.resolvedLanguage || i18n.language)
  const ref = useRef<HTMLTextAreaElement>(null)
  const length = promptLength(props.value)
  const counter = counterState(length, props.maxChars)

  useLayoutEffect(() => {
    const el = ref.current
    if (!el) return
    el.style.height = 'auto'
    const style = getComputedStyle(el)
    const lineHeight = Number.parseFloat(style.lineHeight) || 20
    const chrome =
      Number.parseFloat(style.paddingTop) +
      Number.parseFloat(style.paddingBottom) +
      Number.parseFloat(style.borderTopWidth) +
      Number.parseFloat(style.borderBottomWidth)
    const next = autoGrowHeight({
      scrollHeight: el.scrollHeight,
      lineHeight,
      chrome: Number.isFinite(chrome) ? chrome : 0,
    })
    el.style.height = `${next.height}px`
    el.style.overflowY = next.scroll ? 'auto' : 'hidden'
  }, [props.value])

  const errorId = 'image-prompt-error'
  const errorText =
    props.error === 'prompt_too_long'
      ? t('The prompt is too long.')
      : t('Describe the image you want.')

  return (
    <div className='space-y-1.5'>
      <label htmlFor='image-prompt' className='text-sm font-medium'>
        {t('Prompt')}
      </label>
      <Textarea
        {...{ [COMPOSER_FIELD_ATTR]: 'prompt' }}
        ref={ref}
        id='image-prompt'
        value={props.value}
        disabled={props.disabled}
        placeholder={t('A lighthouse on a cliff at dusk, oil painting')}
        aria-invalid={props.error ? true : undefined}
        aria-describedby={props.error ? errorId : undefined}
        className='field-sizing-fixed max-h-none min-h-0 resize-none'
        onChange={(e) => props.onChange(e.target.value)}
        onKeyDown={(e) => {
          if (e.key === 'Enter' && (e.ctrlKey || e.metaKey)) {
            e.preventDefault()
            props.onSubmit()
          }
        }}
      />
      <div className='flex min-h-4 items-start justify-between gap-2 text-xs'>
        <p
          id={errorId}
          role={props.error ? 'alert' : undefined}
          className='text-destructive'
        >
          {props.error ? errorText : null}
        </p>
        {counter !== 'ok' && (
          <p
            className={
              counter === 'over'
                ? 'text-destructive shrink-0 tabular-nums'
                : 'text-muted-foreground shrink-0 tabular-nums'
            }
          >
            {formatNumber(length, locale)} /{' '}
            {formatNumber(props.maxChars, locale)}
          </p>
        )}
      </div>
    </div>
  )
}
