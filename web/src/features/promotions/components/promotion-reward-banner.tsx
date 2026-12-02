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
import { useQuery, useQueryClient } from '@tanstack/react-query'
import { useRouter, useRouterState } from '@tanstack/react-router'
import { Gift, Mail, Sparkles } from 'lucide-react'
import { useMemo, useState } from 'react'
import { useTranslation } from 'react-i18next'
import { toast } from 'sonner'

import { Button } from '@/components/ui/button'
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog'
import { Markdown } from '@/components/ui/markdown'
import { getSelf } from '@/lib/api'
import { useAuthStore } from '@/stores/auth-store'

import { claimSelfPromotionReward, getSelfPromotionReward } from '../api'
import {
  DEFAULT_PROMOTION_REWARD_BANNER,
  getPromotionRewardStatusLabel,
  sanitizePromotionBannerHtml,
} from '../lib'
import {
  dismissRewardBanner,
  isRewardBannerDismissed,
  isRewardBannerQuietRoute,
} from '../lib/reward-banner-dismissal'

function BannerContent({
  format,
  content,
}: {
  format: 'plain_text' | 'markdown' | 'html'
  content: string
}) {
  if (format === 'html') {
    const sanitized = sanitizePromotionBannerHtml(content)
    return <div dangerouslySetInnerHTML={{ __html: sanitized }} />
  }

  if (format === 'markdown') {
    return <Markdown className='prose-sm max-w-none'>{content}</Markdown>
  }

  return <p className='text-sm leading-6 whitespace-pre-wrap'>{content}</p>
}

export function PromotionRewardBanner() {
  const { t } = useTranslation()
  const router = useRouter()
  const queryClient = useQueryClient()
  const setUser = useAuthStore((s) => s.auth.setUser)
  const pathname = useRouterState({ select: (state) => state.location.pathname })
  // Closing is remembered per user for this browser session, so both mounts (console layout and
  // Images frame) and a full reload keep it closed. The state covers blocked storage.
  const [closedInMemory, setClosedInMemory] = useState<string | null>(null)
  const [claiming, setClaiming] = useState(false)
  // Mounted on the console layout and the Images frame, which signed-out visitors can open.
  const signedIn = useAuthStore((s) => !!s.auth.user)

  const rewardQuery = useQuery({
    queryKey: ['self-promotion-reward'],
    queryFn: getSelfPromotionReward,
    staleTime: 60 * 1000,
    enabled: signedIn,
  })

  const reward = rewardQuery.data?.data
  const banner = reward?.banner ?? DEFAULT_PROMOTION_REWARD_BANNER

  const userId = useAuthStore((s) => s.auth.user?.id ?? 0)
  const dismissId = `${userId}:${reward?.promotion_code ?? ''}`
  const dismissed =
    closedInMemory === dismissId ||
    isRewardBannerDismissed(userId, reward?.promotion_code ?? '')
  const dismiss = () => {
    dismissRewardBanner(userId, reward?.promotion_code ?? '')
    setClosedInMemory(dismissId)
  }

  const shouldShow =
    signedIn &&
    !isRewardBannerQuietRoute(pathname) &&
    rewardQuery.data?.success &&
    reward?.has_pending_reward &&
    reward?.activity_type === 'trial_coupon' &&
    reward?.reward_status === 'pending_email' &&
    !dismissed

  const primaryLabel = useMemo(() => {
    if (banner.primary_button) return banner.primary_button
    if (!reward?.email_bound) return t('Bind email to claim trial coupon')
    return t('Claim Trial Coupon')
  }, [banner.primary_button, reward?.email_bound, t])

  const secondaryLabel = banner.secondary_button || t('Later')

  const helperText = useMemo(() => {
    if (!reward) return ''
    if (!reward.email_bound) {
      return t('Pending Email Binding')
    }
    if (!reward.email_domain_allowed) {
      return t(
        'Bind Gmail, iCloud, Outlook, 163, QQ, Hotmail or another eligible email to claim your trial coupon'
      )
    }
    return t(getPromotionRewardStatusLabel(reward.reward_status))
  }, [reward, t])

  const handleRefreshUser = async () => {
    const self = await getSelf().catch(() => null)
    if (self?.success && self.data) {
      setUser(self.data)
    }
  }

  const handlePrimaryAction = async () => {
    if (!reward) return
    if (!reward.email_bound) {
      await router.navigate({ to: '/profile' })
      return
    }

    setClaiming(true)
    try {
      const res = await claimSelfPromotionReward()
      if (res.success) {
        toast.success(t('Granted Reward'))
        await Promise.all([
          rewardQuery.refetch(),
          handleRefreshUser(),
          queryClient.invalidateQueries({ queryKey: ['status'] }),
        ])
      }
    } finally {
      setClaiming(false)
    }
  }

  if (!shouldShow || !reward) return null

  return (
    <Dialog open={shouldShow} onOpenChange={(open) => !open && dismiss()}>
      <DialogContent className='border-warning/30 from-warning/10 via-card to-card max-w-xl overflow-hidden bg-linear-to-br p-0 shadow-xl'>
        <div className='p-6'>
          <div className='flex items-start gap-4'>
            <div className='bg-warning/10 text-warning dark:bg-warning/10 flex h-12 w-12 shrink-0 items-center justify-center rounded-2xl'>
              {reward.email_bound ? (
                <Gift className='h-5 w-5' />
              ) : (
                <Mail className='h-5 w-5' />
              )}
            </div>
            <div className='min-w-0 flex-1 space-y-4'>
              <DialogHeader className='space-y-2 text-left'>
                <div className='text-warning flex items-center gap-2 text-sm font-medium'>
                  <Sparkles className='h-4 w-4' />
                  {t('Registration Trial Coupon')}
                </div>
                <DialogTitle className='text-foreground text-xl leading-7 font-semibold'>
                  {banner.title || t('Bind email to claim trial coupon')}
                </DialogTitle>
                <DialogDescription render={<div />}>
                  <BannerContent
                    format={banner.content_format}
                    content={
                      banner.content || DEFAULT_PROMOTION_REWARD_BANNER.content
                    }
                  />
                </DialogDescription>
              </DialogHeader>

              <div className='text-muted-foreground flex flex-wrap items-center gap-2 text-sm'>
                <span>
                  {t('Trial Coupon Amount')}: {reward.reward_amount}
                </span>
                <span>·</span>
                <span>{helperText}</span>
              </div>

              {!reward.email_domain_allowed &&
                reward.allowed_email_domains.length > 0 && (
                  <div className='text-muted-foreground text-xs'>
                    {t('Eligible email domains')}:&nbsp;
                    {reward.allowed_email_domains.join(', ')}
                  </div>
                )}

              <div className='flex flex-wrap gap-2'>
                <Button onClick={handlePrimaryAction} disabled={claiming}>
                  {claiming ? t('Saving...') : primaryLabel}
                </Button>
                <Button
                  variant='outline'
                  onClick={dismiss}
                  disabled={claiming}
                >
                  {secondaryLabel}
                </Button>
              </div>
            </div>
          </div>
        </div>
      </DialogContent>
    </Dialog>
  )
}
