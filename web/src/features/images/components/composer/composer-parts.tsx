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
import { Link, useRouterState } from '@tanstack/react-router'
import { useTranslation } from 'react-i18next'

import { Alert, AlertDescription } from '@/components/ui/alert'
import { Button } from '@/components/ui/button'
import { Spinner } from '@/components/ui/spinner'
import { formatCurrencyFromUSD, formatQuotaWithCurrency } from '@/lib/currency'
import { ROLE } from '@/lib/roles'
import { useAuthStore } from '@/stores/auth-store'

import type { SubmitFailure } from '../../lib/image-submit'
import type { CoercedField } from '../../lib/images'
import type { ImageAccess } from '../../types'

/** The estimated cost: a flat per-request price when the pricing data has one, otherwise a dash. */
export function CostLine(props: { usd: number | null }) {
  const { t } = useTranslation()
  return (
    <p className='text-muted-foreground flex items-baseline justify-between gap-2 text-xs'>
      <span>{t('Estimated cost')}</span>
      <span className='text-foreground font-medium tabular-nums'>
        {props.usd === null ? '—' : formatCurrencyFromUSD(props.usd)}
      </span>
    </p>
  )
}

/**
 * One line near Generate for a first-time visitor who arrived with a prompt filled in: what this
 * request is estimated to cost and what is left. Nothing is shown when the price is unknown.
 */
export function FirstRunHint(props: { usd: number | null }) {
  const { t } = useTranslation()
  const quota = useAuthStore((s) => s.auth.user?.quota)
  if (props.usd === null) return null
  return (
    <p role='status' className='text-muted-foreground text-xs'>
      {t('This costs about {{cost}}. Your balance: {{balance}}.', {
        cost: formatCurrencyFromUSD(props.usd),
        balance: formatQuotaWithCurrency(quota ?? 0),
      })}
    </p>
  )
}

/** "Size changed to ..." after a model switch had to replace a value the new model lacks. */
export function CoercedNotice(props: { changed: readonly CoercedField[] }) {
  const { t } = useTranslation()
  if (props.changed.length === 0) return null
  const parts: string[] = []
  if (props.changed.includes('size')) parts.push(t('Size'))
  if (props.changed.includes('quality')) parts.push(t('Quality'))
  if (props.changed.includes('count')) parts.push(t('Images'))
  if (props.changed.includes('sourceRef')) parts.push(t('Source image'))
  return (
    <p role='status' className='text-muted-foreground text-xs'>
      {t('Reset for this model: {{fields}}', { fields: parts.join(', ') })}
    </p>
  )
}

/** Why the last submit did not start. A network failure is safe to retry as it is. */
export function SubmitFailureNotice(props: { failure: SubmitFailure | null }) {
  const { t } = useTranslation()
  if (props.failure === null) return null
  let text = t("Couldn't start the request. Try again.")
  if (props.failure === 'quota') {
    text = t('Not enough credits to generate this image.')
  } else if (props.failure === 'busy') {
    text = t('Too many requests. Wait a moment and try again.')
  } else if (props.failure === 'limit') {
    text = t('You reached the image limit. Delete some images to continue.')
  } else if (props.failure === 'conflict') {
    text = t('This request has already finished.')
  } else if (props.failure === 'invalid') {
    text = t('Check the prompt and settings, then try again.')
  } else if (props.failure === 'unavailable') {
    text = t('Images are not available right now.')
  } else if (props.failure === 'unpriced') {
    text = t(
      'This model has no price set yet. Ask an administrator to set its price.'
    )
  } else if (props.failure === 'not_configured') {
    text = t("Image generation isn't set up yet.")
  } else if (props.failure === 'network') {
    text = t(
      "We couldn't reach the server. Try again; you will not be charged twice."
    )
  }
  return (
    <Alert variant='destructive'>
      <AlertDescription>
        {text}{' '}
        {props.failure === 'quota' && (
          <Link to='/wallet' className='font-medium underline'>
            {t('Add credits')}
          </Link>
        )}
      </AlertDescription>
    </Alert>
  )
}

/**
 * No group is bound for Images yet, so generating and editing are off. An admin gets the link to
 * the setting; everyone else only learns that it is not set up (browsing still works).
 */
export function NotConfiguredNotice() {
  const { t } = useTranslation()
  const isAdmin = useAuthStore((s) => (s.auth.user?.role ?? 0) >= ROLE.ADMIN)
  return (
    <Alert>
      <AlertDescription>
        {t("Image generation isn't set up yet.")}{' '}
        {isAdmin && (
          <Link
            to='/system-settings/content/$section'
            params={{ section: 'image-studio' }}
            className='font-medium underline'
          >
            {t('Set it up')}
          </Link>
        )}
      </AlertDescription>
    </Alert>
  )
}

export type GenerateButtonProps = {
  access: ImageAccess
  /** An admin has bound a group for Images. */
  configured: boolean
  /** The request edits an image. */
  editing: boolean
  pending: boolean
  /** No model to choose (the list is empty or still loading). */
  noModels: boolean
}

/**
 * The submit control for every access state: a sign-in link for visitors, a disabled button with
 * the wallet link next to it (the notice above) when the account has no credits, and the real
 * submit button otherwise.
 */
export function GenerateButton(props: GenerateButtonProps) {
  const { t } = useTranslation()
  const href = useRouterState({ select: (s) => s.location.href })

  if (props.access === 'signed_out') {
    return (
      <Button
        className='w-full'
        size='lg'
        render={<Link to='/sign-in' search={{ redirect: href }} />}
      >
        {t('Sign in to generate')}
      </Button>
    )
  }
  const disabled =
    props.access !== 'ok' ||
    !props.configured ||
    props.noModels ||
    props.pending
  return (
    <Button type='submit' size='lg' className='w-full' disabled={disabled}>
      {props.pending && <Spinner className='size-4' aria-hidden='true' />}
      {props.pending && t('Starting...')}
      {!props.pending && (props.editing ? t('Edit image') : t('Generate'))}
    </Button>
  )
}
