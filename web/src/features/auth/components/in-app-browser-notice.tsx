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
import { Copy, X } from 'lucide-react'
import { useState } from 'react'
import { useTranslation } from 'react-i18next'

import { Alert, AlertAction } from '@/components/ui/alert'
import { Button } from '@/components/ui/button'
import { useCopyToClipboard } from '@/hooks/use-copy-to-clipboard'

import { useInAppBrowser } from '../hooks/use-in-app-browser'

const DISMISSED_KEY = 'in_app_browser_notice_dismissed'

function readDismissed(): boolean {
  try {
    return window.sessionStorage.getItem(DISMISSED_KEY) === '1'
  } catch {
    return false
  }
}

/**
 * One line shown in an app's embedded browser: sign-in works best in the
 * system browser. Only a hint; no intent:// or scheme redirect is attempted.
 * Dismissal lasts for the browser session.
 */
export function InAppBrowserNotice(props: { className?: string }) {
  const { t } = useTranslation()
  const { inApp } = useInAppBrowser()
  const [dismissed, setDismissed] = useState(readDismissed)
  const { copyToClipboard } = useCopyToClipboard()

  if (!inApp || dismissed) return null

  const dismiss = () => {
    setDismissed(true)
    try {
      window.sessionStorage.setItem(DISMISSED_KEY, '1')
    } catch {
      // Storage may be blocked; the notice then returns on the next visit.
    }
  }

  return (
    <Alert role='status' className={props.className}>
      <p className='text-foreground pe-8 text-sm'>
        {t('For the smoothest sign-in, open this page in your browser')}
      </p>
      <div className='mt-1'>
        <Button
          type='button'
          size='sm'
          variant='outline'
          className='gap-1.5'
          onClick={() => void copyToClipboard(window.location.href)}
        >
          <Copy aria-hidden='true' className='size-3.5' />
          {t('Copy link')}
        </Button>
      </div>
      <AlertAction>
        <Button
          type='button'
          size='icon'
          variant='ghost'
          className='size-7'
          aria-label={t('Dismiss')}
          onClick={dismiss}
        >
          <X aria-hidden='true' className='size-4' />
        </Button>
      </AlertAction>
    </Alert>
  )
}
