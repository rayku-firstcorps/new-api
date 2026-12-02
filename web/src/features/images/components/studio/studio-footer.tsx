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
import { useTranslation } from 'react-i18next'

import { toIntlLocale } from '@/i18n/languages'
import { formatQuotaWithCurrency } from '@/lib/currency'
import { formatNumber } from '@/lib/format'

import { useMonthSummary } from '../../hooks/use-month-summary'

/**
 * The foot of the left column: what this month's images cost (from My images) and the link to the
 * gallery. A cost that is unknown for some images is said so and never counted as 0; nothing is
 * requested for a visitor who is signed out.
 */
export function StudioFooter(props: { signedIn: boolean }) {
  const { t, i18n } = useTranslation()
  const locale = toIntlLocale(i18n.resolvedLanguage || i18n.language)
  const summary = useMonthSummary(props.signedIn)
  const data = summary.data

  let text: string | null = null
  if (data) {
    const count = `${formatNumber(data.count, locale)}${data.truncated ? '+' : ''}`
    const cost = data.quota === null ? '—' : formatQuotaWithCurrency(data.quota)
    text = t('This month: {{count}} images, {{cost}}', { count, cost })
  }

  return (
    <div className='flex flex-wrap items-center justify-between gap-x-4 gap-y-1 border-t pt-3 text-sm'>
      <div className='text-muted-foreground min-w-0'>
        {text}
        {data && data.unpriced > 0 && (
          <span className='block text-xs'>
            {t('Cost unknown for {{count}} images', {
              count: formatNumber(data.unpriced, locale),
            })}
          </span>
        )}
      </div>
      <Link
        to='/images/gallery'
        search={props.signedIn ? { tab: 'mine' } : {}}
        className='font-medium underline-offset-4 hover:underline'
      >
        {t('Gallery')} <span aria-hidden='true'>→</span>
      </Link>
    </div>
  )
}
