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
import { useQuery } from '@tanstack/react-query'
import { Gift } from 'lucide-react'
import { useMemo } from 'react'
import { useTranslation } from 'react-i18next'

import { Skeleton } from '@/components/ui/skeleton'
import { getImageConfig, listShowcase } from '@/features/images/api'
import { SafeImage } from '@/features/images/components/shared/safe-image'
import { imageKeys } from '@/features/images/hooks/query-keys'
import { isAllowedImageUrl } from '@/features/images/lib/image-url'
import { getPublicPromotionByCode } from '@/features/promotions/api'
import { useStatus } from '@/hooks/use-status'
import { toIntlLocale } from '@/i18n/languages'
import { formatQuotaWithCurrency } from '@/lib/currency'
import { getModuleAccessFromStatus } from '@/lib/nav-modules'

import {
  parsePreviewPromotion,
  previewRewardKind,
  type PreviewPromotion,
  type PreviewRewardKind,
} from '../../lib/signup-preview'
import { getPromotionCode } from '../../lib/storage'
import { SignupBonusHint } from './signup-bonus-hint'

const PREVIEW_IMAGE_COUNT = 3
/** Thumbnail row height in px (Tailwind `h-16`), fixed so nothing shifts while loading. */
const THUMB_HEIGHT = 64

function readPromotionCode(): string {
  if (typeof window === 'undefined') return ''
  const params = new URLSearchParams(window.location.search)
  return (
    params.get('promotion_code')?.trim() ||
    params.get('promo')?.trim() ||
    getPromotionCode()
  )
}

type PreviewState =
  | { phase: 'hidden' }
  | { phase: 'loading' }
  | {
      phase: 'ready'
      promotion: PreviewPromotion
      images: Array<{ id: string; src: string; width: number; height: number }>
      hosts: string[]
    }

/**
 * Decides whether the gallery preview shows. Shown only when the stored or
 * URL promotion code resolves, the link recommends the gallery, the images
 * module is open to signed-out visitors and the showcase has pictures. Any
 * failure leaves the page exactly as it was without the preview.
 */
function useSignupGalleryPreview(): PreviewState {
  const { status } = useStatus()
  const code = useMemo(readPromotionCode, [])
  const moduleAccess = getModuleAccessFromStatus(
    status as Record<string, unknown> | null,
    'images'
  )
  const candidate =
    Boolean(code) && moduleAccess.enabled && !moduleAccess.requireAuth

  // Same key and result as the landing dialog, so the request is shared.
  const promotionQuery = useQuery({
    queryKey: ['promotion-landing-link-public', code],
    queryFn: async (): Promise<unknown> => {
      const res = await getPublicPromotionByCode(code)
      return res.data || null
    },
    enabled: candidate,
    retry: false,
  })
  const promotion = parsePreviewPromotion(promotionQuery.data)
  const eligible = candidate && promotion?.recommendedStart === 'images'

  const configQuery = useQuery({
    queryKey: imageKeys.config(),
    queryFn: ({ signal }) => getImageConfig({ signal }),
    enabled: eligible,
    staleTime: 60_000,
    retry: false,
    meta: { errorToast: false },
  })
  const showcaseQuery = useQuery({
    queryKey: ['signup-gallery-preview', 'showcase'],
    queryFn: ({ signal }) =>
      listShowcase({ limit: PREVIEW_IMAGE_COUNT }, { signal }),
    enabled: eligible,
    staleTime: 60_000,
    retry: false,
    meta: { errorToast: false },
  })

  if (!candidate) return { phase: 'hidden' }
  // Until the link is known to recommend the gallery the page looks exactly as it does without a
  // preview; the skeleton is only for the showcase that loads after that.
  if (promotionQuery.isPending) return { phase: 'hidden' }
  if (promotionQuery.isError || !eligible) return { phase: 'hidden' }
  if (configQuery.isError || showcaseQuery.isError) return { phase: 'hidden' }
  if (!configQuery.data || !showcaseQuery.data) return { phase: 'loading' }

  const hosts = configQuery.data.showcaseHosts
  const images = showcaseQuery.data.images
    .map((image) => ({
      id: image.id,
      src: image.thumbUrl || image.url,
      width: image.width || THUMB_HEIGHT,
      height: image.height || THUMB_HEIGHT,
    }))
    .filter((image) => isAllowedImageUrl(image.src, hosts))
    .slice(0, PREVIEW_IMAGE_COUNT)
  if (images.length === 0 || !promotion) return { phase: 'hidden' }

  return { phase: 'ready', promotion, images, hosts }
}

function RewardLine(props: { kind: PreviewRewardKind; quota: number }) {
  const { t, i18n } = useTranslation()
  if (props.kind === 'none') return null

  const amount = formatQuotaWithCurrency(props.quota, {
    locale: toIntlLocale(i18n.resolvedLanguage || i18n.language),
  })
  return (
    <p className='text-primary flex items-center gap-2 text-sm'>
      <Gift className='size-4 shrink-0' aria-hidden />
      {props.kind === 'trial_coupon'
        ? t('Claim {{amount}} in trial credits after you bind a common email', {
            amount,
          })
        : t('Sign up and get {{amount}} in free credits', { amount })}
    </p>
  )
}

/**
 * The sign-up page's top notice: for gallery ads a strip with three showcase
 * thumbnails and one reward line; otherwise the usual signup bonus hint. The
 * two reward lines never appear together.
 */
export function SignupPromoSection() {
  const { t } = useTranslation()
  const preview = useSignupGalleryPreview()

  if (preview.phase === 'hidden') return <SignupBonusHint />

  const promotion = preview.phase === 'ready' ? preview.promotion : null
  const rewardKind = promotion ? previewRewardKind(promotion) : 'none'
  const title = promotion?.title || t('Create AI images · sign up to start')

  return (
    <>
      <section
        aria-label={title}
        aria-busy={preview.phase === 'loading'}
        className='border-border bg-card space-y-2 rounded-lg border p-3'
      >
        <p className='truncate text-sm font-medium'>{title}</p>
        <ul className='grid grid-cols-3 gap-2'>
          {preview.phase === 'ready'
            ? preview.images.map((image) => (
                <li
                  key={image.id}
                  className='bg-muted relative h-16 overflow-hidden rounded-md'
                >
                  <SafeImage
                    src={image.src}
                    hosts={preview.hosts}
                    alt={t('Sample image')}
                    width={image.width}
                    height={image.height}
                    loading='eager'
                  />
                </li>
              ))
            : Array.from({ length: PREVIEW_IMAGE_COUNT }, (_, index) => (
                <li key={index} className='h-16'>
                  <Skeleton
                    aria-hidden='true'
                    className='h-full rounded-md motion-reduce:animate-none'
                  />
                </li>
              ))}
        </ul>
        {promotion && (
          <RewardLine kind={rewardKind} quota={promotion.rewardQuota} />
        )}
      </section>
      {preview.phase === 'ready' && rewardKind === 'none' && (
        <SignupBonusHint />
      )}
    </>
  )
}
