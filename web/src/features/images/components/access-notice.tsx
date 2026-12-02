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

import { Alert, AlertDescription, AlertTitle } from '@/components/ui/alert'
import { Button } from '@/components/ui/button'
import { Skeleton } from '@/components/ui/skeleton'

import { markReturnToImages } from '../lib/image-onboarding'
import type { ImageAccess } from '../types'

/**
 * What the visitor can do right now, on both image pages: nothing while the session resolves, a
 * sign-in prompt for visitors (the showcase stays browsable), and an add-credits prompt when the
 * account clearly has none. Nothing is shown when generating is allowed. UX only: the server
 * decides at generation time.
 */
export function AccessNotice(props: { access: ImageAccess }) {
  const { t } = useTranslation()
  const href = useRouterState({ select: (s) => s.location.href })

  if (props.access === 'ok') return null

  if (props.access === 'loading') {
    return (
      <div aria-busy='true' className='space-y-2'>
        <Skeleton className='h-4 w-48' />
        <Skeleton className='h-4 w-72 max-w-full' />
      </div>
    )
  }

  if (props.access === 'signed_out') {
    return (
      <Alert>
        <AlertTitle>{t('Sign in to generate images')}</AlertTitle>
        <AlertDescription>
          {t('You can browse the showcase without an account.')}
        </AlertDescription>
        <div className='col-start-2 mt-2'>
          <Button
            size='sm'
            render={<Link to='/sign-in' search={{ redirect: href }} />}
          >
            {t('Sign in')}
          </Button>
        </div>
      </Alert>
    )
  }

  return (
    <Alert>
      <AlertTitle>{t('No credits left')}</AlertTitle>
      <AlertDescription>
        {t('Add credits to generate or edit images.')}
      </AlertDescription>
      <div className='col-start-2 mt-2'>
        <Button
          size='sm'
          render={<Link to='/wallet' onClick={() => markReturnToImages()} />}
        >
          {t('Add credits')}
        </Button>
      </div>
    </Alert>
  )
}
