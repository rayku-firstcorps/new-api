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
import type { OnboardingUseCase } from '@/features/auth/types'

import { isOnboardingUseCase } from './progress'

/** Order of the "Where do you want to start?" cards when nothing is recommended. */
export const DEFAULT_START_ORDER: readonly OnboardingUseCase[] = [
  'images',
  'playground',
  'coding',
  'api',
]

/**
 * Where a one-step choice lands. Only the enum decides: the path never comes
 * from the URL, a promotion link or the server. `null` means the choice
 * continues with the key and connect steps.
 */
export type StartPath = '/images/gallery' | '/playground'

export function startPath(choice: OnboardingUseCase): StartPath | null {
  if (choice === 'images') return '/images/gallery'
  if (choice === 'playground') return '/playground'
  return null
}

/** Options to show, in order: the recommended one first, `images` only when its module is on. */
export function buildStartOptions(input: {
  imagesEnabled: boolean
  recommended?: OnboardingUseCase
}): OnboardingUseCase[] {
  const visible = DEFAULT_START_ORDER.filter(
    (choice) => choice !== 'images' || input.imagesEnabled
  )
  const recommended = input.recommended
  if (!recommended || !visible.includes(recommended)) return visible
  return [recommended, ...visible.filter((choice) => choice !== recommended)]
}

/** Reads `recommended_start` defensively: anything but a known option means no recommendation. */
export function parseRecommendedStart(
  payload: unknown
): OnboardingUseCase | undefined {
  if (!payload || typeof payload !== 'object') return undefined
  const data = (payload as Record<string, unknown>).data
  if (!data || typeof data !== 'object') return undefined
  const value = (data as Record<string, unknown>).recommended_start
  return isOnboardingUseCase(value) ? value : undefined
}

/**
 * Initial selection: the user's saved choice wins, then the recommendation,
 * then the first option. A saved choice that is no longer offered is ignored.
 */
export function resolveInitialChoice(input: {
  options: readonly OnboardingUseCase[]
  saved?: OnboardingUseCase
  recommended?: OnboardingUseCase
}): OnboardingUseCase {
  const { options, saved, recommended } = input
  if (saved && options.includes(saved)) return saved
  if (recommended && options.includes(recommended)) return recommended
  return options[0] ?? 'coding'
}
