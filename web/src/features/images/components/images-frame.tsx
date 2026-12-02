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
import type { ReactNode } from 'react'

import { PublicLayout } from '@/components/layout'
import { NotFoundError } from '@/features/errors/not-found-error'
import { PromotionRewardBanner } from '@/features/promotions/components/promotion-reward-banner'

import { useImageConfig } from '../hooks/use-image-config'

/**
 * The public layout both image pages share. While the module is switched off on the server
 * (`GET /api/images/config` answers 403 / 404) the regular not-found page is shown instead of an
 * error.
 */
export function ImagesFrame(props: { children: ReactNode }) {
  const { unavailable } = useImageConfig()
  if (unavailable) return <NotFoundError />
  return (
    <PublicLayout showMainContainer={false}>
      <main className='mx-auto w-full max-w-[1600px] px-4 pt-20 pb-10 md:px-6'>
        {props.children}
      </main>
      <PromotionRewardBanner />
    </PublicLayout>
  )
}
