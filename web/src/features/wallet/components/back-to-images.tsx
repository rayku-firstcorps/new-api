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
import { useEffect, useState } from 'react'
import { useTranslation } from 'react-i18next'

import { Alert, AlertDescription } from '@/components/ui/alert'
import { Button } from '@/components/ui/button'
import {
  clearReturnToImages,
  hasReturnToImages,
} from '@/features/images/lib/image-onboarding'

/**
 * "Back to Images" after a top-up that started on the image pages (the pages leave a `return_to`
 * marker in sessionStorage before going to the wallet). The button appears once the wallet shows
 * credits again (the balance refreshes after every successful top-up and redemption) and the
 * marker is cleared the moment it does. No payment return URL is involved.
 */
export function BackToImages(props: { toppedUp: boolean }) {
  const { t } = useTranslation()
  const [marked] = useState(hasReturnToImages)
  const [shown, setShown] = useState(false)

  if (marked && props.toppedUp && !shown) setShown(true)
  useEffect(() => {
    if (shown) clearReturnToImages()
  }, [shown])

  if (!shown) return null
  return (
    <Alert role='status'>
      <AlertDescription className='flex flex-col gap-2 sm:flex-row sm:items-center sm:justify-between'>
        <span>{t('Credits added. Ready to create images?')}</span>
        <Button
          size='sm'
          className='self-start sm:self-auto'
          render={<Link to='/images/gallery' />}
        >
          {t('Back to Images')}
        </Button>
      </AlertDescription>
    </Alert>
  )
}
