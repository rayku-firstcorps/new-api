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

import { toIntlLocale } from '@/i18n/languages'
import { formatQuotaWithCurrency, getCurrencyDisplay } from '@/lib/currency'
import { formatNumber } from '@/lib/format'
import { useAuthStore } from '@/stores/auth-store'

import { useComposerOptions } from '../../hooks/use-composer-options'
import { useImageEstimate } from '../../hooks/use-image-estimate'
import { useImagesFlags } from '../../hooks/use-images-flags'
import { useOwnImages } from '../../hooks/use-own-images'
import {
  trackWelcomeCta,
  trackWelcomeDismissed,
} from '../../lib/image-analytics'
import { imagesAffordable } from '../../lib/image-welcome'
import type { ImageAccess, ImageStudioConfig } from '../../types'
import { WelcomePanel } from './welcome-panel'

export type GalleryWelcomeProps = {
  /** Only the Showcase tab shows the panel. */
  active: boolean
  access: ImageAccess
  config: ImageStudioConfig | null
  /** The first showcase image, opened by "Try a sample"; `null` until the showcase has loaded. */
  sampleId: string | null
  onTrySample: (id: string) => void
}

/**
 * Decides whether the welcome panel shows: a signed-in viewer on the Showcase tab who has no
 * images of their own yet and has not dismissed it. Nothing is requested for anyone else, and
 * the price lookup waits until the panel is going to show.
 */
export function GalleryWelcome(props: GalleryWelcomeProps) {
  const { i18n } = useTranslation()
  const locale = toIntlLocale(i18n.resolvedLanguage || i18n.language)
  const quota = useAuthStore((s) => s.auth.user?.quota)
  const { flags, mark } = useImagesFlags()

  const access = props.access
  const capable = access === 'ok' || access === 'no_quota'
  const own = useOwnImages(props.active && capable && !flags.welcomeDismissed)
  const visible =
    props.active && capable && !flags.welcomeDismissed && own === 'none'

  const priced = visible && access === 'ok'
  const options = useComposerOptions({ config: props.config, signedIn: priced })
  const model = options.models[0]?.model ?? ''
  const perImageUsd = useImageEstimate({
    model,
    group: options.group,
    count: 1,
    enabled: priced && model !== '',
  })

  if (!visible || (access !== 'ok' && access !== 'no_quota')) return null

  const balanceUsd = (quota ?? 0) / getCurrencyDisplay().config.quotaPerUnit
  const affordable = imagesAffordable(balanceUsd, perImageUsd)
  const sampleId = props.sampleId
  return (
    <WelcomePanel
      access={access}
      balance={formatQuotaWithCurrency(quota ?? 0)}
      approxCount={
        affordable === null ? null : formatNumber(affordable, locale)
      }
      onTrySample={
        sampleId === null
          ? null
          : () => {
              trackWelcomeCta()
              props.onTrySample(sampleId)
            }
      }
      onDismiss={() => {
        trackWelcomeDismissed()
        void mark('welcomeDismissed')
      }}
    />
  )
}
