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
import { useCallback, useState } from 'react'

import { trackNextStep } from '../lib/image-analytics'
import type { TrackedJob } from './use-job-tracker'
import { useImagesFlags } from './use-images-flags'
import type { OwnImages } from './use-own-images'

export type NextStepAction = 'canvas' | 'gallery' | 'keys'

/** The first finished picture of a list of requests, as an image reference (`null` when none). */
export function firstResultRef(jobs: readonly TrackedJob[]): string | null {
  for (const entry of jobs) {
    if (entry.job?.status !== 'succeeded') continue
    const ref = entry.job.resultRefs[0]
    if (ref) return ref
  }
  return null
}

/**
 * The "next steps" card after the first successful request of this session. It shows while the
 * saved flag `images_next_step_shown` is unset; picking an action or closing it sets the flag, so
 * it never comes back (also in later sessions and on other devices). The picture is latched when
 * the first result arrives, so dismissing the request card does not take the next steps away.
 * It is only for an account that had no pictures of its own when the page loaded: the first answer
 * of the library lookup is kept, so the finished request (which refreshes that lookup) does not
 * count, and an existing user with many pictures never sees "your first image".
 */
export function useNextStep(args: {
  jobs: readonly TrackedJob[]
  signedIn: boolean
  ownImages: OwnImages
}) {
  const { flags, mark, ready } = useImagesFlags()
  const [initialOwn, setInitialOwn] = useState<OwnImages>('loading')
  if (initialOwn === 'loading' && args.ownImages !== 'loading') {
    setInitialOwn(args.ownImages)
  }
  const [latched, setLatched] = useState<string | null>(null)
  const [closed, setClosed] = useState(false)

  const found = firstResultRef(args.jobs)
  if (found !== null && latched === null && args.signedIn) setLatched(found)

  const visible =
    args.signedIn &&
    ready &&
    initialOwn === 'none' &&
    !flags.nextStepShown &&
    !closed &&
    latched !== null

  const finish = useCallback(
    (action?: NextStepAction) => {
      if (action) trackNextStep(action)
      setClosed(true)
      void mark('nextStepShown')
    },
    [mark]
  )

  return { imageRef: visible ? latched : null, finish }
}
