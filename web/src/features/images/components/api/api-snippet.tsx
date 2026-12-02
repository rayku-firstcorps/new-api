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
import { ChevronDown } from 'lucide-react'
import { useState } from 'react'
import { useTranslation } from 'react-i18next'

import { CodeSnippetTabs } from '@/components/code-snippet-tabs'
import {
  Collapsible,
  CollapsibleContent,
  CollapsibleTrigger,
} from '@/components/ui/collapsible'
import { useGatewayBaseUrl } from '@/hooks/use-gateway-base-url'
import { cn } from '@/lib/utils'

import { API_EXAMPLE_PROMPT } from '../../constants'
import { buildApiSnippets } from '../../lib/image-api-snippets'
import type { ImageParams } from '../../types'

export type ApiSnippetProps = {
  /** The composer's current settings (model, size, quality, count). Its prompt is never used. */
  params: ImageParams
}

/**
 * "Use the API": curl, Python and Node examples for the same request, collapsed by default. They
 * use the real gateway address, a placeholder key and a fixed example prompt: the user's prompt
 * is deliberately not in the snippet.
 */
export function ApiSnippet(props: ApiSnippetProps) {
  const { t } = useTranslation()
  const [open, setOpen] = useState(false)
  const baseUrl = useGatewayBaseUrl()
  const snippets = buildApiSnippets({
    baseUrl,
    apiKeyPlaceholder: 'YOUR_API_KEY',
    model: props.params.model || 'your-image-model',
    size: props.params.size,
    quality: props.params.quality,
    count: props.params.count,
    prompt: API_EXAMPLE_PROMPT,
  })

  return (
    <Collapsible open={open} onOpenChange={setOpen}>
      <section aria-label={t('Use the API')} className='rounded-xl border'>
        <CollapsibleTrigger className='hover:bg-foreground/5 focus-visible:ring-ring/50 flex w-full items-center justify-between gap-2 rounded-xl px-4 py-3 text-left text-sm font-medium outline-none focus-visible:ring-3'>
          {t('Use the API')}
          <ChevronDown
            className={cn(
              'size-4 shrink-0 motion-safe:transition-transform',
              open && 'rotate-180'
            )}
            aria-hidden='true'
          />
        </CollapsibleTrigger>
        <CollapsibleContent>
          <div className='space-y-3 px-4 pb-4'>
            <p className='text-muted-foreground text-sm'>
              {t(
                'Call the same models from your own code with an API key. The examples use your current settings and an example prompt.'
              )}
            </p>
            <CodeSnippetTabs snippets={snippets} />
          </div>
        </CollapsibleContent>
      </section>
    </Collapsible>
  )
}
