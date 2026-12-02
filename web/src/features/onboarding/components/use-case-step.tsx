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
import { Code2, FlaskConical, Images, TerminalSquare } from 'lucide-react'
import type { ComponentType } from 'react'
import { useTranslation } from 'react-i18next'

import { Badge } from '@/components/ui/badge'
import { Label } from '@/components/ui/label'
import { RadioGroup, RadioGroupItem } from '@/components/ui/radio-group'
import type { OnboardingUseCase } from '@/features/auth/types'
import { cn } from '@/lib/utils'

import { isOnboardingUseCase } from '../lib/progress'

interface UseCaseStepProps {
  /** Cards to show, already ordered (recommended first). */
  options: readonly OnboardingUseCase[]
  value: OnboardingUseCase
  /** Gets the "Recommended" text badge; never changes behaviour by itself. */
  recommended?: OnboardingUseCase
  onChange: (value: OnboardingUseCase) => void
  /** When false, the coding card describes generic client setup instead of CC Switch. */
  ccSwitchEnabled: boolean
}

interface UseCaseOption {
  titleKey: string
  descriptionKey: string
  icon: ComponentType<{ className?: string }>
}

function getUseCaseOption(
  value: OnboardingUseCase,
  ccSwitchEnabled: boolean
): UseCaseOption {
  switch (value) {
    case 'images':
      return {
        titleKey: 'Images & gallery',
        descriptionKey:
          'Browse sample images and create your own from the same prompt',
        icon: Images,
      }
    case 'playground':
      return {
        titleKey: 'Try it online first',
        descriptionKey:
          'No local tools needed. Chat with models right in the Playground.',
        icon: FlaskConical,
      }
    case 'api':
      return {
        titleKey: 'Code / API integration',
        descriptionKey:
          'Use OpenAI or Anthropic SDKs, or curl, inside your own application.',
        icon: Code2,
      }
    case 'coding':
      return {
        titleKey: 'AI coding / clients',
        descriptionKey: ccSwitchEnabled
          ? 'Claude Code, Codex, Gemini and CC Switch with one-click import.'
          : 'Connect Claude Code, Codex, Gemini or any other AI client.',
        icon: TerminalSquare,
      }
  }
}

/** 4 cards read best as 2 x 2 (a 4-column row is too narrow inside the wizard card); 3 cards fit one row. */
function gridColumns(count: number): string {
  return count === 3 ? 'sm:grid-cols-3' : 'sm:grid-cols-2'
}

export function UseCaseStep(props: UseCaseStepProps) {
  const { t } = useTranslation()

  return (
    <div className='space-y-3'>
      <Label id='onboarding-use-case-label' className='sr-only'>
        {t('Choose a starting point')}
      </Label>
      <RadioGroup
        value={props.value}
        onValueChange={(value) => {
          if (isOnboardingUseCase(value)) props.onChange(value)
        }}
        aria-labelledby='onboarding-use-case-label'
        className={cn('grid gap-3', gridColumns(props.options.length))}
      >
        {props.options.map((value) => {
          const option = getUseCaseOption(value, props.ccSwitchEnabled)
          return (
            <Label
              key={value}
              htmlFor={`onboarding-use-case-${value}`}
              className='hover:border-primary/40 focus-within:border-primary/50 has-data-[checked]:border-primary has-data-[checked]:ring-primary/20 group bg-card border-muted flex cursor-pointer flex-col gap-3 rounded-xl border p-4 font-normal transition-all has-data-[checked]:ring-2'
            >
              <div className='flex items-start gap-3'>
                <RadioGroupItem
                  id={`onboarding-use-case-${value}`}
                  value={value}
                  className='mt-1'
                />
                <div className='min-w-0'>
                  <span className='flex flex-wrap items-center gap-2 text-base leading-none font-semibold'>
                    {t(option.titleKey)}
                    {props.recommended === value && (
                      <Badge variant='secondary'>{t('Recommended')}</Badge>
                    )}
                  </span>
                  <p className='text-muted-foreground mt-2 text-sm'>
                    {t(option.descriptionKey)}
                  </p>
                </div>
                <option.icon
                  aria-hidden='true'
                  className='text-muted-foreground/70 group-hover:text-primary group-has-data-[checked]:text-primary ml-auto size-5 shrink-0 transition'
                />
              </div>
            </Label>
          )
        })}
      </RadioGroup>
    </div>
  )
}
