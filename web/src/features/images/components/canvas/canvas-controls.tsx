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
import { Maximize, Minus, Plus, WandSparkles } from 'lucide-react'
import { useId } from 'react'
import { useTranslation } from 'react-i18next'

import { Button } from '@/components/ui/button'
import { Label } from '@/components/ui/label'
import { Switch } from '@/components/ui/switch'

export type CanvasControlsProps = {
  /** 100 = 100%. */
  zoomPercent: number
  linkedOnly: boolean
  onLinkedOnly: (value: boolean) => void
  onZoomIn: () => void
  onZoomOut: () => void
  onResetZoom: () => void
  onFit: () => void
  onTidy: () => void
}

/** Zoom, fit, tidy and the "Linked only" switch: a labelled toolbar above the viewport. */
export function CanvasControls(props: CanvasControlsProps) {
  const { t } = useTranslation()
  const switchId = useId()
  return (
    <div
      role='toolbar'
      aria-label={t('Canvas controls')}
      className='flex flex-wrap items-center gap-x-3 gap-y-2'
    >
      <div className='flex items-center gap-0.5'>
        <Button
          type='button'
          variant='ghost'
          size='icon-sm'
          aria-label={t('Zoom out')}
          aria-keyshortcuts='-'
          onClick={props.onZoomOut}
        >
          <Minus aria-hidden='true' />
        </Button>
        <Button
          type='button'
          variant='ghost'
          size='sm'
          className='min-w-12 tabular-nums'
          aria-label={t('Zoom {{percent}} percent. Reset to 100 percent', {
            percent: props.zoomPercent,
          })}
          aria-keyshortcuts='0'
          onClick={props.onResetZoom}
        >
          {`${props.zoomPercent}%`}
        </Button>
        <Button
          type='button'
          variant='ghost'
          size='icon-sm'
          aria-label={t('Zoom in')}
          aria-keyshortcuts='+'
          onClick={props.onZoomIn}
        >
          <Plus aria-hidden='true' />
        </Button>
      </div>
      <Button
        type='button'
        variant='outline'
        size='sm'
        aria-label={t('Fit all images in view')}
        aria-keyshortcuts='F'
        onClick={props.onFit}
      >
        <Maximize aria-hidden='true' />
        {t('Fit')}
      </Button>
      <Button
        type='button'
        variant='outline'
        size='sm'
        aria-label={t('Tidy up: put every node back in its automatic place')}
        onClick={props.onTidy}
      >
        <WandSparkles aria-hidden='true' />
        {t('Tidy up')}
      </Button>
      <div className='flex items-center gap-2'>
        <Switch
          id={switchId}
          size='sm'
          checked={props.linkedOnly}
          onCheckedChange={props.onLinkedOnly}
        />
        <Label htmlFor={switchId} className='text-xs font-normal'>
          {t('Linked only')}
        </Label>
      </div>
    </div>
  )
}
