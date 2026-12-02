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
import { describe, expect, test } from 'vitest'

import {
  detectInAppBrowser,
  isOAuthProviderBlockedInWebView,
} from '../in-app-browser'

const IN_APP_AGENTS = {
  wechat:
    'Mozilla/5.0 (Linux; Android 13; Pixel 7 Build/TQ3A.230901.001; wv) AppleWebKit/537.36 (KHTML, like Gecko) Version/4.0 Chrome/116.0.0.0 Mobile Safari/537.36 XWEB/1160065 MMWEBSDK/20231201 MMWEBID/1234 MicroMessenger/8.0.44.2502(0x28002C51) WeChat/arm64 Weixin NetType/WIFI Language/zh_CN ABI/arm64',
  'wechat (iOS)':
    'Mozilla/5.0 (iPhone; CPU iPhone OS 17_1 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Mobile/15E148 MicroMessenger/8.0.43(0x18002b2b) NetType/WIFI Language/zh_CN',
  qq: 'Mozilla/5.0 (Linux; Android 12; V2118A Build/SP1A.210812.003; wv) AppleWebKit/537.36 (KHTML, like Gecko) Version/4.0 Chrome/107.0.5304.141 Mobile Safari/537.36 V1_AND_SQ_8.9.78_4548_YYB_D A_898078000 QQ/8.9.78.12275',
  'qq (iOS)':
    'Mozilla/5.0 (iPhone; CPU iPhone OS 16_6 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Mobile/15E148 QQ/8.9.80.612 V1_IPH_SQ_8.9.80_1_APP_A Pixel/1170 MiniAppEnable SimpleUISwitch/0 StatusBarHeight/47',
  weibo:
    'Mozilla/5.0 (iPhone; CPU iPhone OS 17_0 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Mobile/15E148 Weibo (iPhone14,5__weibo__13.9.1__iphone__os17.0)',
  douyin:
    'Mozilla/5.0 (Linux; Android 13; 22081212C Build/TKQ1.220829.002; wv) AppleWebKit/537.36 (KHTML, like Gecko) Version/4.0 Chrome/114.0.5735.131 Mobile Safari/537.36 aweme_230100 JsSdk/1.0 NetType/WIFI Channel/xiaomi_aweme_1128_64 ByteLocale/zh-CN',
  tiktok:
    'Mozilla/5.0 (iPhone; CPU iPhone OS 17_0 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Mobile/15E148 musical_ly_32.5.0 JsSdk/2.0 NetType/WIFI Channel/App Store ByteLocale/en Region/US',
  facebook:
    'Mozilla/5.0 (iPhone; CPU iPhone OS 17_0 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Mobile/15E148 [FBAN/FBIOS;FBAV/430.0.0.38.112;FBBV/553322222;FBDV/iPhone14,5;FBMD/iPhone;FBSN/iOS;FBSV/17.0;FBSS/3;FBID/phone;FBLC/en_US;FBOP/5]',
  'facebook (Android)':
    'Mozilla/5.0 (Linux; Android 13; SM-S918B Build/TP1A.220624.014; wv) AppleWebKit/537.36 (KHTML, like Gecko) Version/4.0 Chrome/117.0.0.0 Mobile Safari/537.36 [FB_IAB/FB4A;FBAV/430.0.0.37.109;]',
  instagram:
    'Mozilla/5.0 (iPhone; CPU iPhone OS 17_0 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Mobile/15E148 Instagram 310.0.0.21.108 (iPhone14,5; iOS 17_0; en_US; en; scale=3.00; 1170x2532; 540966453)',
  line: 'Mozilla/5.0 (Linux; Android 13; SM-G991B Build/TP1A.220624.014; wv) AppleWebKit/537.36 (KHTML, like Gecko) Version/4.0 Chrome/116.0.0.0 Mobile Safari/537.36 Line/13.18.1 LIFF',
  x: 'Mozilla/5.0 (Linux; Android 13; Pixel 7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/116.0.0.0 Mobile Safari/537.36 TwitterAndroid',
} as const

const EXPECTED_KIND: Record<keyof typeof IN_APP_AGENTS, string> = {
  wechat: 'wechat',
  'wechat (iOS)': 'wechat',
  qq: 'qq',
  'qq (iOS)': 'qq',
  weibo: 'weibo',
  douyin: 'douyin',
  tiktok: 'douyin',
  facebook: 'facebook',
  'facebook (Android)': 'facebook',
  instagram: 'instagram',
  line: 'line',
  x: 'x',
}

const BROWSER_AGENTS = {
  'iOS Safari':
    'Mozilla/5.0 (iPhone; CPU iPhone OS 17_1 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/17.1 Mobile/15E148 Safari/604.1',
  'iOS Chrome':
    'Mozilla/5.0 (iPhone; CPU iPhone OS 17_1 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) CriOS/119.0.6045.109 Mobile/15E148 Safari/604.1',
  'Android Chrome':
    'Mozilla/5.0 (Linux; Android 14; Pixel 8) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/119.0.0.0 Mobile Safari/537.36',
  'Android Firefox':
    'Mozilla/5.0 (Android 14; Mobile; rv:120.0) Gecko/120.0 Firefox/120.0',
  'Android QQ Browser (stand-alone)':
    'Mozilla/5.0 (Linux; U; Android 13; zh-cn; M2102K1AC Build/TKQ1.221114.001) AppleWebKit/537.36 (KHTML, like Gecko) Version/4.0 Chrome/89.0.4389.116 MQQBrowser/13.9 Mobile Safari/537.36',
  'Android Samsung Internet':
    'Mozilla/5.0 (Linux; Android 13; SAMSUNG SM-S918B) AppleWebKit/537.36 (KHTML, like Gecko) SamsungBrowser/23.0 Chrome/115.0.0.0 Mobile Safari/537.36',
  'Windows Chrome':
    'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/119.0.0.0 Safari/537.36',
  'macOS Safari':
    'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/17.1 Safari/605.1.15',
  'Linux Firefox':
    'Mozilla/5.0 (X11; Linux x86_64; rv:120.0) Gecko/20100101 Firefox/120.0',
} as const

describe('detectInAppBrowser', () => {
  test.each(Object.entries(IN_APP_AGENTS))(
    'the %s embedded browser is recognised with its kind',
    (name, userAgent) => {
      expect(detectInAppBrowser(userAgent)).toEqual({
        inApp: true,
        kind: EXPECTED_KIND[name as keyof typeof IN_APP_AGENTS],
      })
    }
  )

  test.each(Object.entries(BROWSER_AGENTS))(
    '%s is a normal browser and is not flagged',
    (_name, userAgent) => {
      expect(detectInAppBrowser(userAgent)).toEqual({
        inApp: false,
        kind: null,
      })
    }
  )

  test('an unnamed Android WebView is flagged as other', () => {
    const webView =
      'Mozilla/5.0 (Linux; Android 13; Pixel 7 Build/TQ3A.230901.001; wv) AppleWebKit/537.36 (KHTML, like Gecko) Version/4.0 Chrome/116.0.0.0 Mobile Safari/537.36'
    expect(detectInAppBrowser(webView)).toEqual({ inApp: true, kind: 'other' })
  })

  test.each([undefined, null, ''])('%s user agent is not flagged', (value) => {
    expect(detectInAppBrowser(value)).toEqual({ inApp: false, kind: null })
  })
})

describe('isOAuthProviderBlockedInWebView', () => {
  test('Google is blocked whichever field carries the name', () => {
    expect(isOAuthProviderBlockedInWebView('oidc', 'Google')).toBe(true)
    expect(isOAuthProviderBlockedInWebView('custom-google-login', '')).toBe(
      true
    )
  })

  test('providers that accept WebViews stay available', () => {
    expect(isOAuthProviderBlockedInWebView('github')).toBe(false)
    expect(isOAuthProviderBlockedInWebView('oidc', 'Keycloak')).toBe(false)
    expect(isOAuthProviderBlockedInWebView(undefined)).toBe(false)
  })
})
