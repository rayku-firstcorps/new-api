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
import { cleanup, render, screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { toast } from 'sonner'
import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest'

import { copyToClipboard } from '@/lib/copy-to-clipboard'

import type { SystemStatus } from '../../types'
import { InAppBrowserNotice } from '../in-app-browser-notice'
import { OAuthProviders } from '../oauth-providers'

vi.mock('sonner', () => ({ toast: { success: vi.fn(), error: vi.fn() } }))
vi.mock('@/lib/copy-to-clipboard', () => ({ copyToClipboard: vi.fn() }))
vi.mock('../../hooks/use-oauth-login', () => ({
  useOAuthLogin: () => ({
    isLoading: false,
    githubButtonText: '',
    githubButtonDisabled: false,
    handleGitHubLogin: vi.fn(),
    handleDiscordLogin: vi.fn(),
    handleOIDCLogin: vi.fn(),
    handleLinuxDOLogin: vi.fn(),
    handleTelegramLogin: vi.fn(),
    handleCustomOAuthLogin: vi.fn(),
  }),
}))

const WECHAT_UA =
  'Mozilla/5.0 (iPhone; CPU iPhone OS 17_1 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Mobile/15E148 MicroMessenger/8.0.43(0x18002b2b) NetType/WIFI Language/zh_CN'
const SAFARI_UA =
  'Mozilla/5.0 (iPhone; CPU iPhone OS 17_1 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/17.1 Mobile/15E148 Safari/604.1'

const status = {
  github_oauth: true,
  oidc_enabled: true,
  oidc_display_name: 'Google',
  custom_oauth_providers: [
    { id: 1, slug: 'google-work', name: 'Work login' },
    { id: 2, slug: 'acme', name: 'Acme SSO' },
  ],
} as unknown as SystemStatus

function setUserAgent(value: string) {
  vi.spyOn(window.navigator, 'userAgent', 'get').mockReturnValue(value)
}

beforeEach(() => {
  window.sessionStorage.clear()
})

afterEach(() => {
  cleanup()
  vi.restoreAllMocks()
  vi.clearAllMocks()
})

describe('OAuthProviders in an embedded browser', () => {
  test('providers that refuse WebViews are hidden and the others stay', () => {
    setUserAgent(WECHAT_UA)

    render(<OAuthProviders status={status} />)

    expect(
      screen.getByRole('button', { name: /Continue with GitHub/ })
    ).toBeVisible()
    expect(
      screen.getByRole('button', { name: 'Continue with Acme SSO' })
    ).toBeVisible()
    expect(
      screen.queryByRole('button', { name: 'Continue with Google' })
    ).not.toBeInTheDocument()
    expect(
      screen.queryByRole('button', { name: 'Continue with Work login' })
    ).not.toBeInTheDocument()
  })

  test('nothing is rendered when every configured provider is hidden', () => {
    setUserAgent(WECHAT_UA)

    const { container } = render(
      <OAuthProviders
        status={
          { oidc_enabled: true, oidc_display_name: 'Google' } as SystemStatus
        }
      />
    )

    expect(container).toBeEmptyDOMElement()
  })

  test('in a normal browser every provider is shown', () => {
    setUserAgent(SAFARI_UA)

    render(<OAuthProviders status={status} />)

    expect(
      screen.getByRole('button', { name: 'Continue with Google' })
    ).toBeVisible()
    expect(
      screen.getByRole('button', { name: 'Continue with Work login' })
    ).toBeVisible()
  })
})

describe('InAppBrowserNotice', () => {
  test('is not shown in a normal browser', () => {
    setUserAgent(SAFARI_UA)

    const { container } = render(<InAppBrowserNotice />)

    expect(container).toBeEmptyDOMElement()
  })

  test('copies the current page address and confirms with the existing toast', async () => {
    setUserAgent(WECHAT_UA)
    vi.mocked(copyToClipboard).mockResolvedValue(true)
    window.history.pushState({}, '', '/sign-up?promotion_code=ad1')

    render(<InAppBrowserNotice />)
    await userEvent.click(screen.getByRole('button', { name: 'Copy link' }))

    expect(copyToClipboard).toHaveBeenCalledWith(window.location.href)
    expect(window.location.href).toContain('promotion_code=ad1')
    expect(toast.success).toHaveBeenCalled()
  })

  test('shows an error toast when copying fails', async () => {
    setUserAgent(WECHAT_UA)
    vi.mocked(copyToClipboard).mockResolvedValue(false)
    vi.spyOn(console, 'warn').mockImplementation(() => {})

    render(<InAppBrowserNotice />)
    await userEvent.click(screen.getByRole('button', { name: 'Copy link' }))

    expect(toast.error).toHaveBeenCalled()
  })

  test('is dismissible and stays dismissed for the session', async () => {
    setUserAgent(WECHAT_UA)

    const first = render(<InAppBrowserNotice />)
    expect(
      screen.getByText(
        'For the smoothest sign-in, open this page in your browser'
      )
    ).toBeVisible()
    await userEvent.click(screen.getByRole('button', { name: 'Dismiss' }))
    expect(first.container).toBeEmptyDOMElement()

    first.unmount()
    const second = render(<InAppBrowserNotice />)
    expect(second.container).toBeEmptyDOMElement()
  })

  test('still works when session storage is blocked', async () => {
    setUserAgent(WECHAT_UA)
    vi.spyOn(window.sessionStorage, 'getItem').mockImplementation(() => {
      throw new Error('blocked')
    })
    vi.spyOn(window.sessionStorage, 'setItem').mockImplementation(() => {
      throw new Error('blocked')
    })

    const view = render(<InAppBrowserNotice />)
    await userEvent.click(screen.getByRole('button', { name: 'Dismiss' }))

    expect(view.container).toBeEmptyDOMElement()
  })
})
