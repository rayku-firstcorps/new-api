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
import { Search } from 'lucide-react'
import { useEffect, useRef, useState } from 'react'
import { useTranslation } from 'react-i18next'

import { Input } from '@/components/ui/input'
import { useDebounce } from '@/hooks/use-debounce'

import { IMAGE_MAX_Q_LENGTH } from '../../constants'

const SEARCH_DEBOUNCE_MS = 300

/**
 * The prompt search box. Typing is debounced into the URL (`onChange` gets the trimmed text
 * once the user pauses); a change that comes from outside (Clear filters, Back) replaces the
 * text. The search text is the only free text that ever enters the address bar.
 */
export function GallerySearch(props: {
  value: string
  onChange: (value: string) => void
}) {
  const { t } = useTranslation()
  const [text, setText] = useState(props.value)
  const debounced = useDebounce(text, SEARCH_DEBOUNCE_MS)
  const pushed = useRef(props.value)
  const { onChange } = props

  useEffect(() => {
    // Only a settled value is pushed: right after an outside reset the debounced text is stale.
    if (debounced !== text) return
    const next = debounced.trim()
    if (next === pushed.current) return
    pushed.current = next
    onChange(next)
  }, [debounced, text, onChange])

  useEffect(() => {
    if (props.value === pushed.current) return
    pushed.current = props.value
    setText(props.value)
  }, [props.value])

  return (
    <div className='relative w-full min-w-48 sm:w-64'>
      <Search
        aria-hidden='true'
        className='text-muted-foreground pointer-events-none absolute start-2.5 top-1/2 size-4 -translate-y-1/2'
      />
      <Input
        type='search'
        value={text}
        maxLength={IMAGE_MAX_Q_LENGTH}
        onChange={(e) => setText(e.target.value)}
        aria-label={t('Search prompts')}
        placeholder={t('Search prompts')}
        className='ps-8'
      />
    </div>
  )
}
