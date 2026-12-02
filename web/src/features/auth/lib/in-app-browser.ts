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
export type InAppBrowserKind =
  | 'wechat'
  | 'qq'
  | 'weibo'
  | 'douyin'
  | 'facebook'
  | 'instagram'
  | 'line'
  | 'x'
  | 'other'

export type InAppBrowserInfo =
  | { inApp: true; kind: InAppBrowserKind }
  | { inApp: false; kind: null }

/**
 * User-agent markers the host apps put in their embedded browsers. Order
 * matters: WeChat's Android WebView also carries QQ's `MQQBrowser` token, and
 * several apps add `; wv)`, so the specific apps are tested before `other`.
 *
 * Markers that belong to stand-alone browsers (`MQQBrowser`, `QQBrowser`,
 * `UCBrowser`, `CriOS`, `FxiOS`) are deliberately absent. The list ages as the
 * apps change; a miss only means the notice stays hidden.
 */
const IN_APP_MARKERS: ReadonlyArray<readonly [InAppBrowserKind, RegExp]> = [
  ['wechat', /MicroMessenger|WeChat|Wechat/],
  ['qq', /(?:^|\s)QQ\/\d|V1_AND_SQ_/],
  ['weibo', /weibo/i],
  ['douyin', /aweme|douyin|musical_ly|bytedancewebview|tiktok/i],
  ['instagram', /Instagram/i],
  ['facebook', /FBAN\/|FBAV\/|FB_IAB\/|FBIOS\//],
  ['line', /(?:^|[\s;])Line\/\d/],
  ['x', /TwitterAndroid|Twitter for (?:iPhone|iPad|Android)/i],
  // Android System WebView announces itself with the `wv` token, whichever app
  // embeds it. iOS has no equally reliable marker, so nothing is guessed there.
  ['other', /;\s*wv\)/],
]

/** Whether this user agent belongs to an app's embedded browser. */
export function detectInAppBrowser(
  userAgent: string | null | undefined
): InAppBrowserInfo {
  const ua = typeof userAgent === 'string' ? userAgent : ''
  for (const [kind, pattern] of IN_APP_MARKERS) {
    if (pattern.test(ua)) return { inApp: true, kind }
  }
  return { inApp: false, kind: null }
}

/**
 * OAuth providers whose authorization page refuses embedded WebViews.
 * Matched case-insensitively against the provider's key, slug and name.
 *
 * - `google`: "Use secure browsers" policy; embedded user agents get
 *   `403 disallowed_useragent` (developers.google.com/identity/protocols/oauth2/policies#browsers).
 *
 * Providers that cannot be shown to refuse WebViews stay visible.
 */
export const WEBVIEW_BLOCKED_OAUTH_PROVIDERS: readonly string[] = ['google']

export function isOAuthProviderBlockedInWebView(
  ...identifiers: Array<string | null | undefined>
): boolean {
  const haystack = identifiers.filter(Boolean).join(' ').toLowerCase()
  return WEBVIEW_BLOCKED_OAUTH_PROVIDERS.some((name) => haystack.includes(name))
}
