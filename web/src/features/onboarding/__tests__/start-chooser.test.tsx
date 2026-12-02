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
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { act, render, screen, waitFor } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { beforeEach, describe, expect, it, vi } from 'vitest'

import type { OnboardingUseCase } from '@/features/auth/types'
import { useAuthStore } from '@/stores/auth-store'

import { OnboardingWizard } from '../onboarding-wizard'

const navigateTo = vi.hoisted(() => vi.fn())
const updateOnboarding = vi.hoisted(() => vi.fn())
const fetchRecommendedStart = vi.hoisted(() => vi.fn())
const trackFeature = vi.hoisted(() => vi.fn())
const getApiKeys = vi.hoisted(() => vi.fn())
const statusRef = vi.hoisted(() => ({ current: {} as Record<string, unknown> }))

vi.mock('@tanstack/react-router', () => ({
  Navigate: (props: Record<string, unknown>) => {
    navigateTo(props)
    return null
  },
  Link: (props: { children?: React.ReactNode }) => <a>{props.children}</a>,
}))

vi.mock('@/hooks/use-status', () => ({
  useStatus: () => ({ status: statusRef.current, loading: false }),
}))

vi.mock('@/hooks/use-system-config', () => ({
  useSystemConfig: () => ({
    systemName: 'TestSite',
    logo: '/l.png',
    loading: false,
  }),
}))

vi.mock('@/lib/analytics', () => ({ trackFeature }))

vi.mock('@/features/keys/api', () => ({
  getApiKeys,
  createApiKey: vi.fn(),
  fetchTokenKey: vi.fn(),
}))

vi.mock('@/lib/api', () => ({
  getSelf: vi.fn().mockResolvedValue({ success: true, data: { quota: 0 } }),
  getUserModels: vi.fn().mockResolvedValue({ success: true, data: [] }),
}))
vi.mock('../api', () => ({ updateOnboarding, fetchRecommendedStart }))
vi.mock('@/features/security/components/dialogs/email-bind-dialog', () => ({
  EmailBindDialog: () => null,
}))

const IMAGES_ON = { HeaderNavModules: { images: { enabled: true } } }

function renderWizard(options?: {
  status?: Record<string, unknown>
  setting?: string
}) {
  statusRef.current = {
    onboarding_enabled: true,
    onboarding_auto_open: true,
    ...IMAGES_ON,
    ...options?.status,
  }
  useAuthStore.setState((state) => ({
    auth: {
      ...state.auth,
      user: {
        id: 7,
        username: 'newbie',
        role: 1,
        quota: 0,
        setting: options?.setting ?? '{}',
      },
      accessToken: 'token',
    },
  }))
  const client = new QueryClient({
    defaultOptions: { queries: { retry: false } },
  })
  return render(
    <QueryClientProvider client={client}>
      <OnboardingWizard />
    </QueryClientProvider>
  )
}

function radioNames() {
  return screen.getAllByRole('radio').map((radio) => {
    const label = radio.closest('label')
    return label?.textContent ?? ''
  })
}

function radio(name: RegExp) {
  return screen.getByRole('radio', { name })
}

function withTitle(choice: OnboardingUseCase) {
  return {
    images: /Images & gallery/,
    playground: /Try it online first/,
    coding: /AI coding/,
    api: /Code \/ API integration/,
  }[choice]
}

beforeEach(() => {
  navigateTo.mockReset()
  updateOnboarding.mockReset()
  updateOnboarding.mockResolvedValue({ success: true, data: {} })
  fetchRecommendedStart.mockReset()
  fetchRecommendedStart.mockResolvedValue(undefined)
  trackFeature.mockReset()
  getApiKeys.mockReset()
  getApiKeys.mockResolvedValue({ success: true, data: { items: [] } })
  window.localStorage.clear()
})

describe('start chooser options', () => {
  it('lists images, playground, coding, api with images preselected and no badge', async () => {
    renderWizard()

    await screen.findAllByRole('radio')
    const names = radioNames()
    expect(names).toHaveLength(4)
    expect(names[0]).toMatch(/Images & gallery/)
    expect(names[1]).toMatch(/Try it online first/)
    expect(names[2]).toMatch(/AI coding/)
    expect(names[3]).toMatch(/Code \/ API integration/)
    expect(radio(withTitle('images'))).toBeChecked()
    expect(screen.queryByText('Recommended')).not.toBeInTheDocument()
  })

  it('hides the images option when the images module is off', async () => {
    renderWizard({
      status: { HeaderNavModules: { images: { enabled: false } } },
    })

    await screen.findAllByRole('radio')
    expect(screen.getAllByRole('radio')).toHaveLength(3)
    expect(screen.queryByRole('radio', { name: /Images & gallery/ })).toBeNull()
    expect(radio(withTitle('playground'))).toBeChecked()
  })
})

describe('start chooser recommendation', () => {
  it('moves the recommended option first with a text badge and preselects it', async () => {
    fetchRecommendedStart.mockResolvedValue('api')
    renderWizard()

    await waitFor(() => expect(radioNames()[0]).toMatch(/Code \/ API/))
    expect(radioNames()[0]).toMatch(/Recommended/)
    expect(screen.getAllByText('Recommended')).toHaveLength(1)
    expect(radio(withTitle('api'))).toBeChecked()
  })

  it('lets the saved choice win over the recommendation while keeping the order and badge', async () => {
    fetchRecommendedStart.mockResolvedValue('api')
    renderWizard({ setting: '{"onboarding_use_case":"coding"}' })

    await waitFor(() => expect(radioNames()[0]).toMatch(/Code \/ API/))
    expect(radio(withTitle('coding'))).toBeChecked()
    expect(radio(withTitle('api'))).not.toBeChecked()
  })

  it('ignores a recommendation that arrives after the user picked an option', async () => {
    let resolve: (value: OnboardingUseCase) => void = () => {}
    fetchRecommendedStart.mockReturnValue(
      new Promise<OnboardingUseCase>((r) => {
        resolve = r
      })
    )
    const user = userEvent.setup()
    renderWizard()

    await user.click(
      await screen.findByRole('radio', { name: withTitle('coding') })
    )
    await act(async () => resolve('api'))

    expect(radioNames()[0]).toMatch(/Images & gallery/)
    expect(screen.queryByText('Recommended')).not.toBeInTheDocument()
    expect(radio(withTitle('coding'))).toBeChecked()
  })

  it('never navigates because of a recommendation', async () => {
    fetchRecommendedStart.mockResolvedValue('images')
    renderWizard()

    await screen.findAllByRole('radio')
    await waitFor(() => expect(fetchRecommendedStart).toHaveBeenCalled())
    expect(navigateTo).not.toHaveBeenCalled()
    expect(updateOnboarding).not.toHaveBeenCalled()
  })
})

describe('start chooser confirmation', () => {
  it('finishes in one step and opens the gallery for images', async () => {
    const user = userEvent.setup()
    renderWizard()

    expect(await screen.findByText(/Pick a starting point/)).toBeInTheDocument()
    expect(screen.queryByText(/Three quick steps/)).not.toBeInTheDocument()
    expect(screen.queryByRole('button', { name: 'Next' })).toBeNull()
    await user.click(screen.getByRole('button', { name: 'Start' }))

    await waitFor(() =>
      expect(navigateTo).toHaveBeenCalledWith(
        expect.objectContaining({ to: '/images/gallery' })
      )
    )
    expect(updateOnboarding).toHaveBeenCalledWith({
      completed: true,
      use_case: 'images',
    })
    expect(getApiKeys).not.toHaveBeenCalled()
    expect(trackFeature).toHaveBeenCalledWith('onboarding.start_chosen', {
      choice: 'images',
      recommended: false,
    })
  })

  it('finishes in one step and opens the playground without creating a key', async () => {
    const user = userEvent.setup()
    renderWizard()

    await user.click(
      await screen.findByRole('radio', { name: withTitle('playground') })
    )
    await user.click(screen.getByRole('button', { name: 'Start' }))

    await waitFor(() =>
      expect(navigateTo).toHaveBeenCalledWith(
        expect.objectContaining({ to: '/playground' })
      )
    )
    expect(updateOnboarding).toHaveBeenCalledWith({
      completed: true,
      use_case: 'playground',
    })
    expect(getApiKeys).not.toHaveBeenCalled()
  })

  it('reports recommended = true when the user starts with the recommended option', async () => {
    fetchRecommendedStart.mockResolvedValue('playground')
    const user = userEvent.setup()
    renderWizard()

    await waitFor(() => expect(radioNames()[0]).toMatch(/Try it online/))
    await user.click(screen.getByRole('button', { name: 'Start' }))

    await waitFor(() => expect(navigateTo).toHaveBeenCalled())
    expect(trackFeature).toHaveBeenCalledWith('onboarding.start_chosen', {
      choice: 'playground',
      recommended: true,
    })
  })

  it('keeps the three steps for coding and tracks the choice once', async () => {
    const user = userEvent.setup()
    renderWizard()

    await user.click(
      await screen.findByRole('radio', { name: withTitle('coding') })
    )
    expect(screen.getByText(/Three quick steps/)).toBeInTheDocument()
    await user.click(screen.getByRole('button', { name: 'Next' }))

    expect(
      await screen.findByText('Prepare credits and an API key')
    ).toBeInTheDocument()
    expect(navigateTo).not.toHaveBeenCalled()
    expect(updateOnboarding).toHaveBeenCalledWith({ use_case: 'coding' })
    expect(
      trackFeature.mock.calls.filter(
        (call) => call[0] === 'onboarding.start_chosen'
      )
    ).toEqual([
      ['onboarding.start_chosen', { choice: 'coding', recommended: false }],
    ])
  })

  it('keeps the three steps for api', async () => {
    const user = userEvent.setup()
    renderWizard()

    await user.click(
      await screen.findByRole('radio', { name: withTitle('api') })
    )
    await user.click(screen.getByRole('button', { name: 'Next' }))

    expect(
      await screen.findByText('Prepare credits and an API key')
    ).toBeInTheDocument()
    expect(updateOnboarding).toHaveBeenCalledWith({ use_case: 'api' })
  })
})
