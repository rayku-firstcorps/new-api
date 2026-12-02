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

import { usePromotionFunnel } from '../hooks/use-promotion-funnel'
import {
  buildStartChoiceRows,
  formatFunnelCount,
  formatFunnelRate,
} from '../lib/funnel'
import type { PromotionFunnel } from '../types'

function Metric(props: { label: string; value: string }) {
  return (
    <div className='rounded-lg border p-3'>
      <div className='text-muted-foreground text-xs'>{props.label}</div>
      <div className='mt-1 text-lg font-semibold tabular-nums'>
        {props.value}
      </div>
    </div>
  )
}

function FunnelBody(props: { funnel: PromotionFunnel }) {
  const { t } = useTranslation()
  const funnel = props.funnel
  const rows = buildStartChoiceRows(funnel)
  return (
    <div className='space-y-4'>
      <div className='grid grid-cols-2 gap-3 md:grid-cols-4'>
        <Metric label={t('Clicks')} value={String(funnel.clicks)} />
        <Metric
          label={t('Registrations')}
          value={`${funnel.registrations} (${formatFunnelRate(funnel.registrations, funnel.clicks)})`}
        />
        <Metric
          label={t('Registered users who created an image')}
          value={formatFunnelCount(funnel.image_users, funnel.registrations)}
        />
        <Metric
          label={t('Registered users who topped up')}
          value={formatFunnelCount(funnel.paid_users, funnel.registrations)}
        />
      </div>
      <div>
        <div className='mb-2 text-sm font-medium'>{t('Start choices')}</div>
        <ul className='grid gap-2 sm:grid-cols-2 md:grid-cols-3'>
          {rows.map((row) => (
            <li
              key={row.key}
              className='flex items-center justify-between rounded-lg border px-3 py-2 text-sm'
            >
              <span>{t(row.label)}</span>
              <span className='tabular-nums'>
                {row.count} ({row.share})
              </span>
            </li>
          ))}
        </ul>
      </div>
    </div>
  )
}

/** Funnel and start-choice distribution of one link, shown in its detail dialog. */
export function PromotionFunnelDetail(props: { id: number; open: boolean }) {
  const { t } = useTranslation()
  const { data, isLoading } = usePromotionFunnel(props.id, props.open)
  let body = (
    <div className='text-muted-foreground text-sm'>
      {t('Funnel data is unavailable')}
    </div>
  )
  if (isLoading) {
    body = (
      <div className='text-muted-foreground text-sm'>{t('Loading...')}</div>
    )
  } else if (data) {
    body = <FunnelBody funnel={data} />
  }
  return (
    <section aria-label={t('Funnel')} className='space-y-2'>
      <h3 className='text-sm font-semibold'>{t('Funnel')}</h3>
      {body}
      <p className='text-muted-foreground text-xs'>
        {t(
          'Clicks count every visit session; the other numbers cover users registered through this link. Cached for 5 minutes.'
        )}
      </p>
    </section>
  )
}
