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
import { useEffect } from 'react'
import { useTranslation } from 'react-i18next'

import { Button } from '@/components/ui/button'
import { Card, CardContent } from '@/components/ui/card'

import { trackWelcomeShown } from '../../lib/image-analytics'
import { markReturnToImages } from '../../lib/image-onboarding'

export type WelcomePanelProps = {
  /** `ok`: the account can generate; `no_quota`: it has no credits yet. */
  access: 'ok' | 'no_quota'
  /** The balance, already formatted. */
  balance: string
  /** Whole images the balance buys at the default model's price; `null` when the price is unknown. */
  approxCount: string | null
  /** Opens the first showcase image; `null` while the showcase is not loaded. */
  onTrySample: (() => void) | null
  onDismiss: () => void
}

/**
 * The first-visit guide above the showcase: what the balance buys, three steps, and one click
 * that opens the first sample (whose popup has "Use this prompt"). Not modal: the gallery stays
 * usable underneath. Reports `welcome_shown` once per mount.
 */
export function WelcomePanel(props: WelcomePanelProps) {
  const { t } = useTranslation()

  useEffect(() => {
    trackWelcomeShown()
  }, [])

  let balanceLine = t('Add credits to start creating')
  if (props.access === 'ok') {
    balanceLine =
      props.approxCount === null
        ? t('You have {{balance}}.', { balance: props.balance })
        : t('You have {{balance}}, about {{count}} images.', {
            balance: props.balance,
            count: props.approxCount,
          })
  }

  const steps = [
    t('Pick a sample you like'),
    t('Use its prompt'),
    t('Generate, then keep editing on the canvas'),
  ]

  return (
    <section aria-labelledby='images-welcome-title'>
      <Card size='sm'>
        <CardContent className='space-y-3'>
          <div className='space-y-1'>
            <h2 id='images-welcome-title' className='text-base font-medium'>
              {t('Make your first image')}
            </h2>
            <p className='text-muted-foreground text-sm'>{balanceLine}</p>
          </div>
          <ol className='text-muted-foreground grid gap-1.5 text-sm sm:grid-cols-3 sm:gap-3'>
            {steps.map((step, index) => (
              <li key={step} className='flex items-baseline gap-2'>
                <span
                  aria-hidden='true'
                  className='bg-muted text-foreground inline-flex size-5 shrink-0 items-center justify-center rounded-full text-xs font-medium'
                >
                  {index + 1}
                </span>
                <span>{step}</span>
              </li>
            ))}
          </ol>
          <div className='flex flex-wrap gap-2'>
            <Button
              size='sm'
              disabled={props.onTrySample === null}
              onClick={props.onTrySample ?? undefined}
            >
              {t('Try a sample')}
            </Button>
            {props.access === 'no_quota' && (
              <Button
                size='sm'
                variant='outline'
                render={<Link to='/wallet' onClick={() => markReturnToImages()} />}
              >
                {t('Add credits')}
              </Button>
            )}
            <Button size='sm' variant='ghost' onClick={props.onDismiss}>
              {t('Dismiss')}
            </Button>
          </div>
        </CardContent>
      </Card>
    </section>
  )
}
