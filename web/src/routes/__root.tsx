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
import { useQueryClient, type QueryClient } from '@tanstack/react-query'
import { ReactQueryDevtools } from '@tanstack/react-query-devtools'
import {
  createRootRouteWithContext,
  Outlet,
  redirect,
  useLocation,
  useNavigate,
} from '@tanstack/react-router'
import { useEffect } from 'react'

import { NavigationProgress } from '@/components/navigation-progress'
import { Toaster } from '@/components/ui/sonner'
import {
  saveAffiliateCode,
  savePromotionCode,
  saveRegistrationSource,
} from '@/features/auth/lib/storage'
import { GeneralError } from '@/features/errors/general-error'
import { NotFoundError } from '@/features/errors/not-found-error'
import { recordPromotionClick } from '@/features/promotions/api'
import { recordPromotionClickOnce } from '@/features/promotions/lib/click'
import { getSetupStatus } from '@/features/setup/api'
import { SplashAdDialog } from '@/features/splash-ad/components/splash-ad-dialog'
import { useAnalyticsTracker } from '@/hooks/use-analytics-tracker'
import { useSystemConfig } from '@/hooks/use-system-config'
import {
  bootstrapAuthentication,
  clearAuthenticatedClientState,
  clearAuthentication,
} from '@/lib/auth-session'
import { subscribeAuthSessionEvents } from '@/lib/auth-session-sync'
import { resolveLegacyRoute } from '@/lib/legacy-route'
import { getRouteSeo } from '@/lib/seo'
import { useAuthStore } from '@/stores/auth-store'

function RootComponent() {
  const navigate = useNavigate()
  const location = useLocation()
  const queryClient = useQueryClient()

  // Load system configuration (logo, system name, etc.) from backend
  useSystemConfig({ autoLoad: true })
  useAnalyticsTracker()

  useEffect(() => {
    const routeSeo = getRouteSeo(location.pathname, window.location.origin)
    const canonical = document.querySelector<HTMLLinkElement>(
      'link[rel="canonical"]'
    )
    const robots = document.querySelector<HTMLMetaElement>(
      'meta[name="robots"]'
    )
    const openGraphURL = document.querySelector<HTMLMetaElement>(
      'meta[property="og:url"]'
    )

    canonical?.setAttribute('href', routeSeo.canonicalUrl)
    robots?.setAttribute('content', routeSeo.robots)
    openGraphURL?.setAttribute('content', routeSeo.canonicalUrl)
  }, [location.pathname])

  useEffect(() => {
    const searchParams = new URLSearchParams(window.location.search)
    const landingPath = `${window.location.pathname}${window.location.search}`
    const promo =
      searchParams.get('promotion_code')?.trim() ||
      searchParams.get('promo')?.trim()
    const aff =
      searchParams.get('aff_code')?.trim() || searchParams.get('aff')?.trim()

    // 承接外部广告位来源（utm_source / registration_source），无论是否带 promo/aff 都记录
    const source =
      searchParams.get('utm_source')?.trim() ||
      searchParams.get('registration_source')?.trim()
    if (source) {
      saveRegistrationSource(source)
    }

    if (promo) {
      savePromotionCode(promo, 'promotion_code', landingPath)
      // One click per browser session and code, on any landing page (including /sign-up).
      recordPromotionClickOnce(promo, recordPromotionClick)
      return
    }

    if (aff) {
      saveAffiliateCode(aff)
    }
  }, [])

  useEffect(
    () =>
      useAuthStore.subscribe((state, previousState) => {
        const sid = state.auth.session?.sid
        const previousSID = previousState.auth.session?.sid
        if (sid !== previousSID) {
          queryClient.clear()
        }
      }),
    [queryClient]
  )

  useEffect(
    () =>
      subscribeAuthSessionEvents((event) => {
        const currentSID = useAuthStore.getState().auth.session?.sid

        if (event.kind === 'authenticated') {
          if (event.sid === currentSID) return
          if (currentSID) {
            clearAuthentication(false)
          }
          window.location.reload()
          return
        }

        if (currentSID && event.sid === currentSID) {
          clearAuthenticatedClientState(queryClient, false)
          void navigate({ to: '/sign-in', replace: true })
        }
      }),
    [navigate, queryClient]
  )

  return (
    <>
      <NavigationProgress />
      <Outlet />
      <SplashAdDialog />
      <Toaster closeButton duration={5000} position='top-center' richColors />
      {import.meta.env.DEV ? (
        <ReactQueryDevtools buttonPosition='bottom-left' />
      ) : null}
    </>
  )
}

// 同一页面会话内避免重复检查；刷新后重新校验当前服务实例。
let setupStatusChecked = false

export const Route = createRootRouteWithContext<{
  queryClient: QueryClient
}>()({
  // 应用初始化与路由解析前统一校验会话
  beforeLoad: async ({ location }) => {
    const legacyTarget = resolveLegacyRoute(location.href)
    if (legacyTarget) {
      throw redirect({ href: legacyTarget, replace: true })
    }

    const pathname = location?.pathname || ''
    const needsSetupCheck =
      !setupStatusChecked && !pathname.startsWith('/setup')
    const authBootstrap = bootstrapAuthentication()

    // 只检查 setup 状态（如果需要）
    if (needsSetupCheck) {
      const [status] = await Promise.all([
        getSetupStatus().catch((error) => {
          if (import.meta.env.DEV) {
            // eslint-disable-next-line no-console
            console.warn('[root.beforeLoad] setup status check failed', error)
          }
          return null
        }),
        authBootstrap,
      ])

      if (status?.success && status.data) {
        if (!status.data.status) {
          throw redirect({ to: '/setup' })
        }
        setupStatusChecked = true
      }
    } else {
      await authBootstrap
    }
  },
  component: RootComponent,
  notFoundComponent: NotFoundError,
  errorComponent: GeneralError,
})
