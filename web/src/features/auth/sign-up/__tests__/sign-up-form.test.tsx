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
import { act, cleanup, render, screen, waitFor } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { useEffect } from 'react'
import { toast } from 'sonner'
import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest'

import { login, register } from '@/features/auth/api'
import { useStatus } from '@/hooks/use-status'
import { trackFeature } from '@/lib/analytics'

import { SignUpForm } from '../components/sign-up-form'

const PASSWORD = 'Sup3r-secret-pass!'

const redirect = vi.hoisted(() => ({
  handleLoginResult: vi.fn(),
  redirectToLogin: vi.fn(),
}))
const widgets = vi.hoisted(() => ({ verify: [] as Array<(t: string) => void> }))

vi.mock('@/features/auth/api', () => ({
  login: vi.fn(),
  register: vi.fn(),
  wechatLoginByCode: vi.fn(),
  sendEmailVerification: vi.fn(),
}))
vi.mock('@/features/auth/hooks/use-auth-redirect', () => ({
  useAuthRedirect: () => redirect,
}))
vi.mock('@/features/auth/components/oauth-providers', () => ({
  OAuthProviders: () => null,
}))
vi.mock('@/hooks/use-status', () => ({ useStatus: vi.fn() }))
vi.mock('@/lib/analytics', () => ({ trackFeature: vi.fn() }))
vi.mock('sonner', () => ({
  toast: { success: vi.fn(), error: vi.fn(), info: vi.fn() },
}))
// Every mount of the widget (a changed `key` remounts it) records its callback.
vi.mock('@/components/turnstile', () => ({
  Turnstile: (props: { onVerify: (token: string) => void }) => {
    useEffect(() => {
      widgets.verify.push(props.onVerify)
    }, [props.onVerify])
    return <div data-testid='turnstile' />
  },
}))

const bundle = { access_token: 'tok', user: { id: 1 } }

function mockStatus(turnstile: boolean) {
  vi.mocked(useStatus).mockReturnValue({
    status: turnstile
      ? { turnstile_check: true, turnstile_site_key: 'site-key' }
      : {},
    loading: false,
    error: null,
  } as unknown as ReturnType<typeof useStatus>)
}

function verifyWidget(token: string) {
  act(() => widgets.verify.at(-1)?.(token))
}

async function fillAndSubmit() {
  const user = userEvent.setup()
  await user.type(screen.getByPlaceholderText('Enter your username'), 'newbie')
  await user.type(
    screen.getByPlaceholderText('Enter password (8–128 characters)'),
    PASSWORD
  )
  await user.type(screen.getByPlaceholderText('Confirm password'), PASSWORD)
  await user.click(screen.getByRole('button', { name: 'Create account' }))
}

beforeEach(() => {
  widgets.verify.length = 0
  mockStatus(false)
  vi.mocked(register).mockResolvedValue({ success: true, message: '' })
  vi.mocked(login).mockResolvedValue({
    success: true,
    message: '',
    data: bundle,
  } as never)
  redirect.handleLoginResult.mockResolvedValue(true)
})

afterEach(() => {
  cleanup()
  vi.clearAllMocks()
  vi.useRealTimers()
  window.localStorage.clear()
  window.sessionStorage.clear()
})

describe('sign-up auto sign-in without a human check', () => {
  test('a successful registration logs in with the form credentials and hands the result to handleLoginResult', async () => {
    render(<SignUpForm />)

    await fillAndSubmit()

    await waitFor(() =>
      expect(redirect.handleLoginResult).toHaveBeenCalledTimes(1)
    )
    expect(login).toHaveBeenCalledWith({
      username: 'newbie',
      password: PASSWORD,
      turnstile: '',
      passwordEncryptionEnabled: false,
    })
    // No redirect argument: the normal flow lands on /dashboard.
    expect(redirect.handleLoginResult).toHaveBeenCalledWith(bundle)
    expect(redirect.redirectToLogin).not.toHaveBeenCalled()
  })

  test('the register_succeeded event carries only the method', async () => {
    render(<SignUpForm />)

    await fillAndSubmit()

    await waitFor(() => expect(redirect.handleLoginResult).toHaveBeenCalled())
    expect(trackFeature).toHaveBeenCalledTimes(1)
    expect(trackFeature).toHaveBeenCalledWith('auth.register_succeeded', {
      method: 'password',
    })
  })

  test('a failed registration neither logs in nor tracks a registration', async () => {
    vi.mocked(register).mockResolvedValue({
      success: false,
      message: 'Username already taken',
    })
    render(<SignUpForm />)

    await fillAndSubmit()

    await waitFor(() => expect(register).toHaveBeenCalled())
    expect(login).not.toHaveBeenCalled()
    expect(trackFeature).not.toHaveBeenCalled()
    expect(redirect.redirectToLogin).not.toHaveBeenCalled()
  })

  test('a rejected auto login falls back to the sign-in page with the old toast', async () => {
    vi.mocked(login).mockResolvedValue({ success: false, message: 'no' })
    render(<SignUpForm />)

    await fillAndSubmit()

    await waitFor(() => expect(redirect.redirectToLogin).toHaveBeenCalled())
    expect(toast.success).toHaveBeenCalledWith(
      'Account created! Please sign in'
    )
    expect(redirect.handleLoginResult).not.toHaveBeenCalled()
  })

  test('a network error during auto login falls back to the sign-in page', async () => {
    vi.mocked(login).mockRejectedValue(new Error('offline'))
    render(<SignUpForm />)

    await fillAndSubmit()

    await waitFor(() => expect(redirect.redirectToLogin).toHaveBeenCalled())
  })

  test('a login result handleLoginResult cannot process falls back to the sign-in page', async () => {
    redirect.handleLoginResult.mockRejectedValue(new Error('Login failed'))
    render(<SignUpForm />)

    await fillAndSubmit()

    await waitFor(() => expect(redirect.redirectToLogin).toHaveBeenCalled())
  })

  test('a second-step challenge (handleLoginResult returns false) is not treated as a failure', async () => {
    redirect.handleLoginResult.mockResolvedValue(false)
    vi.mocked(login).mockResolvedValue({
      success: true,
      message: '',
      data: {
        require_verification: true,
        flow_token: 'flow',
        expires_at: Math.floor(Date.now() / 1000) + 300,
        methods: [{ method: '2fa', available: true }],
      },
    } as never)
    render(<SignUpForm />)

    await fillAndSubmit()

    await waitFor(() => expect(redirect.handleLoginResult).toHaveBeenCalled())
    expect(redirect.redirectToLogin).not.toHaveBeenCalled()
  })

  test('a false result for a plain login (handler unmounted or session changed) falls back to sign-in', async () => {
    redirect.handleLoginResult.mockResolvedValue(false)
    render(<SignUpForm />)

    await fillAndSubmit()

    await waitFor(() => expect(redirect.redirectToLogin).toHaveBeenCalled())
    expect(toast.success).toHaveBeenCalledWith(
      'Account created! Please sign in'
    )
  })

  test('the password never reaches storage, analytics or toasts, and the fields are cleared', async () => {
    render(<SignUpForm />)

    await fillAndSubmit()

    await waitFor(() => expect(redirect.handleLoginResult).toHaveBeenCalled())
    expect(
      screen.getByPlaceholderText('Enter password (8–128 characters)')
    ).toHaveValue('')
    expect(screen.getByPlaceholderText('Confirm password')).toHaveValue('')

    const sinks = JSON.stringify([
      Object.entries(window.localStorage),
      Object.entries(window.sessionStorage),
      vi.mocked(trackFeature).mock.calls,
      vi.mocked(toast.success).mock.calls,
      vi.mocked(toast.error).mock.calls,
      vi.mocked(toast.info).mock.calls,
    ])
    expect(sinks).not.toContain(PASSWORD)
    expect(window.location.href).not.toContain(PASSWORD)
  })

  test('the password only appears in the register and login payloads, never in a failure path', async () => {
    vi.mocked(login).mockRejectedValue(new Error('offline'))
    render(<SignUpForm />)

    await fillAndSubmit()

    await waitFor(() => expect(redirect.redirectToLogin).toHaveBeenCalled())
    expect(JSON.stringify(vi.mocked(toast.success).mock.calls)).not.toContain(
      PASSWORD
    )
    expect(JSON.stringify(vi.mocked(toast.error).mock.calls)).not.toContain(
      PASSWORD
    )
  })
})

describe('sign-up auto sign-in with the human check on', () => {
  async function submitWithFirstToken() {
    mockStatus(true)
    const rendered = render(<SignUpForm />)
    verifyWidget('register-token')
    await fillAndSubmit()
    return rendered
  }

  test('it waits for a new token after the widget reset, then logs in with it', async () => {
    await submitWithFirstToken()

    await waitFor(() => expect(register).toHaveBeenCalled())
    expect(vi.mocked(register).mock.calls[0][0].turnstile).toBe(
      'register-token'
    )
    // Registration used the token up: no login before a new one arrives.
    expect(
      await screen.findByRole('button', { name: 'Signing you in…' })
    ).toBeDisabled()
    expect(login).not.toHaveBeenCalled()

    const mountsBefore = widgets.verify.length
    expect(mountsBefore).toBeGreaterThan(1) // the widget was remounted
    verifyWidget('login-token')

    await waitFor(() => expect(login).toHaveBeenCalledTimes(1))
    expect(login).toHaveBeenCalledWith(
      expect.objectContaining({ turnstile: 'login-token' })
    )
    await waitFor(() => expect(redirect.handleLoginResult).toHaveBeenCalled())
  })

  test('no new token within 15 seconds falls back to the sign-in page without logging in', async () => {
    vi.useFakeTimers({ shouldAdvanceTime: true })
    await submitWithFirstToken()
    await waitFor(() => expect(register).toHaveBeenCalled())
    await screen.findByRole('button', { name: 'Signing you in…' })

    await act(async () => {
      await vi.advanceTimersByTimeAsync(15_000)
    })

    await waitFor(() => expect(redirect.redirectToLogin).toHaveBeenCalled())
    expect(login).not.toHaveBeenCalled()
    expect(toast.success).toHaveBeenCalledWith(
      'Account created! Please sign in'
    )
  })
})
