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

import { Label } from '@/components/ui/label'
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select'

import {
  getRecommendedStartLabel,
  normalizeRecommendedStart,
  RECOMMENDED_START_VALUES,
  type RecommendedStart,
} from '../lib/recommended-start'

/** The "Recommended start" field of the promotion link form. */
export function RecommendedStartField(props: {
  value: RecommendedStart
  onChange: (value: RecommendedStart) => void
}) {
  const { t } = useTranslation()
  return (
    <div className='grid gap-2'>
      <Label id='promotion-recommended-start-label'>
        {t('Recommended start')}
      </Label>
      <Select
        value={props.value}
        onValueChange={(value) =>
          props.onChange(normalizeRecommendedStart(value))
        }
      >
        <SelectTrigger
          className='w-full'
          aria-labelledby='promotion-recommended-start-label'
        >
          <SelectValue>{t(getRecommendedStartLabel(props.value))}</SelectValue>
        </SelectTrigger>
        <SelectContent>
          {RECOMMENDED_START_VALUES.map((item) => (
            <SelectItem key={item} value={item}>
              {t(getRecommendedStartLabel(item))}
            </SelectItem>
          ))}
        </SelectContent>
      </Select>
      <p className='text-muted-foreground text-xs'>
        {t(
          'Only decides which option is listed first and preselected on the post-sign-up chooser.'
        )}
      </p>
    </div>
  )
}
