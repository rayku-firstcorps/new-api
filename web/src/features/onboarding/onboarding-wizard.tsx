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
import { Navigate } from '@tanstack/react-router'
import { useRef, useState } from 'react'
import { useTranslation } from 'react-i18next'

import { StepNavigation } from '@/components/wizard/step-navigation'
import { WizardShell, type WizardStep } from '@/components/wizard/wizard-shell'
import type { OnboardingUseCase } from '@/features/auth/types'
import { DASHBOARD_DEFAULT_SECTION } from '@/features/dashboard/section-registry'
import { useStatus } from '@/hooks/use-status'
import { useSystemConfig } from '@/hooks/use-system-config'
import { trackFeature } from '@/lib/analytics'
import { getModuleAccessFromStatus } from '@/lib/nav-modules'
import { useAuthStore } from '@/stores/auth-store'

import { fetchRecommendedStart } from './api'
import { ConnectStep } from './components/connect-step'
import { CredentialsStep } from './components/credentials-step'
import { UseCaseStep } from './components/use-case-step'
import { useOnboardingProgress } from './hooks/use-onboarding-progress'
import {
  isUserOnboardingAvailable,
  readOnboardingFlags,
} from './lib/availability'
import { readUserOnboardingSetting } from './lib/progress'
import {
  buildStartOptions,
  resolveInitialChoice,
  startPath,
  type StartPath,
} from './lib/start-choice'
import { ONBOARDING_STEP, type OnboardingSelectedKey } from './types'

const STEPS: WizardStep[] = [
  {
    titleKey: 'Choose where to start',
    descriptionKey: 'Pick what you want to do first',
  },
  {
    titleKey: 'Credits & API key',
    descriptionKey: 'Get a key you can use right away',
  },
  {
    titleKey: 'Connect & test',
    descriptionKey: 'Make your first request',
  },
]

const CARD_TITLES = [
  'Where do you want to start?',
  'Prepare credits and an API key',
  'Connect and make your first call',
]

/** The user's own pick, with the recommendation that was in effect when they made it. */
interface PickedStart {
  choice: OnboardingUseCase
  recommended: OnboardingUseCase | undefined
}

/**
 * User First Setup wizard (`/onboarding`).
 *
 * Step 1 is the "Where do you want to start?" chooser. A promotion link's
 * recommendation only orders the cards, adds a "Recommended" badge and
 * preselects; nothing navigates until the user confirms. Images and
 * Playground finish the wizard right there; coding and API continue with the
 * key and connect steps.
 *
 * Extension points: Step 3 is `components/connect-step.tsx` and receives
 * `{ useCase, selectedKey }`.
 */
export function OnboardingWizard() {
  const { t } = useTranslation()
  const { systemName, logo, loading } = useSystemConfig()
  const { status } = useStatus()
  const user = useAuthStore((state) => state.auth.user)
  const progress = useOnboardingProgress()
  const flags = readOnboardingFlags(status)

  const [step, setStep] = useState<number>(ONBOARDING_STEP.USE_CASE)
  const [selectedKey, setSelectedKey] = useState<OnboardingSelectedKey | null>(
    null
  )
  const [picked, setPicked] = useState<PickedStart | null>(null)
  const [submitting, setSubmitting] = useState(false)
  const [finishing, setFinishing] = useState<StartPath | 'overview' | null>(
    null
  )
  const startChosenTracked = useRef(false)

  // Never blocks rendering; a late answer is ignored once the user has picked.
  const recommendedQuery = useQuery({
    queryKey: ['onboarding', 'recommended-start'],
    queryFn: fetchRecommendedStart,
    retry: false,
    staleTime: 5 * 60 * 1000,
    refetchOnWindowFocus: false,
  })
  const liveRecommended = recommendedQuery.data
  const recommended = picked ? picked.recommended : liveRecommended
  const options = buildStartOptions({
    imagesEnabled: getModuleAccessFromStatus(status, 'images').enabled,
    recommended,
  })
  const useCase =
    picked?.choice ??
    resolveInitialChoice({
      options,
      saved: readUserOnboardingSetting(user).useCase,
      recommended,
    })
  const oneStep = step === ONBOARDING_STEP.USE_CASE && !!startPath(useCase)
  const steps = oneStep ? STEPS.slice(0, 1) : STEPS

  // Status is cached from the first paint; only redirect once it is known.
  if (status && !isUserOnboardingAvailable(flags, user)) {
    return (
      <Navigate
        to='/dashboard/$section'
        params={{ section: DASHBOARD_DEFAULT_SECTION }}
        replace
      />
    )
  }

  const confirmChoice = () => {
    setPicked({ choice: useCase, recommended })
    if (startChosenTracked.current) return
    startChosenTracked.current = true
    trackFeature('onboarding.start_chosen', {
      choice: useCase,
      recommended: useCase === recommended,
    })
  }

  const handleNext = () => {
    trackFeature('onboarding.step_complete', { step })
    if (step === ONBOARDING_STEP.USE_CASE) {
      confirmChoice()
      void progress.saveUseCase(useCase)
    }
    setStep(step + 1)
  }

  const handleStart = async () => {
    if (submitting) return
    const destination = startPath(useCase)
    if (!destination) return
    setSubmitting(true)
    trackFeature('onboarding.step_complete', { step })
    confirmChoice()
    await progress.complete(useCase)
    setFinishing(destination)
  }

  const handleSkip = async () => {
    trackFeature('onboarding.skip', { step })
    await progress.skip()
    setFinishing('overview')
  }

  const handleFinish = async () => {
    trackFeature('onboarding.step_complete', { step })
    setFinishing('overview')
    await progress.complete(useCase)
  }

  if (finishing === 'overview') {
    return (
      <Navigate
        to='/dashboard/$section'
        params={{ section: DASHBOARD_DEFAULT_SECTION }}
        replace
      />
    )
  }
  if (finishing) return <Navigate to={finishing} replace />

  return (
    <WizardShell
      steps={steps}
      currentStep={step}
      title={t('Welcome to {{name}}', { name: systemName })}
      description={
        oneStep
          ? t('Pick a starting point and jump right in')
          : t('Three quick steps to make your first AI request')
      }
      cardTitle={t(CARD_TITLES[step])}
      logo={logo}
      brandLoading={loading}
      onSkip={handleSkip}
      skipLabel={t('Skip, go to console')}
      footer={
        <StepNavigation
          currentStep={step}
          totalSteps={steps.length}
          onBack={() => setStep(step - 1)}
          onNext={handleNext}
          onSubmit={oneStep ? handleStart : handleFinish}
          isSubmitting={submitting}
          submitLabel={oneStep ? t('Start') : t('Finish and open console')}
          submittingLabel={t('Starting…')}
        />
      }
    >
      {step === ONBOARDING_STEP.USE_CASE && (
        <UseCaseStep
          options={options}
          value={useCase}
          recommended={recommended}
          onChange={(choice) => setPicked({ choice, recommended })}
          ccSwitchEnabled={flags.ccSwitch}
        />
      )}
      {step === ONBOARDING_STEP.CREDENTIALS && (
        <CredentialsStep
          flags={flags}
          useCase={useCase}
          selectedKey={selectedKey}
          onSelectKey={setSelectedKey}
        />
      )}
      {step === ONBOARDING_STEP.CONNECT && (
        <ConnectStep
          useCase={useCase}
          selectedKey={selectedKey}
          flags={flags}
          onBack={() => setStep(ONBOARDING_STEP.CREDENTIALS)}
        />
      )}
    </WizardShell>
  )
}
