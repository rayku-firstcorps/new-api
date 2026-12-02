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
import type { TFunction } from 'i18next'

import { CANVAS_NAME_MAX } from '../../../constants'
import { imageErrorCode } from '../../../lib/errors'
import type { CanvasNameError } from '../../../lib/image-canvases'

export type RenameProblem =
  | CanvasNameError
  | 'stale'
  | 'invalid'
  | 'not_found'
  | 'failed'

/** The inline problem a failed rename shows (a 409 conflict is handled by the caller). */
export function renameProblemOf(error: unknown): RenameProblem {
  const code = imageErrorCode(error)
  if (code === 'IMAGE_INVALID') return 'invalid'
  if (code === 'IMAGE_NOT_FOUND') return 'not_found'
  return 'failed'
}

/** The text under a canvas name field for `problem`. */
export function renameProblemText(
  problem: RenameProblem,
  t: TFunction
): string {
  switch (problem) {
    case 'too_long':
      return t('Use at most {{count}} characters.', { count: CANVAS_NAME_MAX })
    case 'invalid_chars':
      return t('The name can not contain control characters.')
    case 'stale':
      return t(
        'This canvas was renamed elsewhere. The latest name is shown; press Enter to rename it anyway.'
      )
    case 'invalid':
      return t('That name is not allowed.')
    case 'not_found':
      return t('That canvas no longer exists.')
    case 'failed':
      return t("Couldn't rename the canvas. Try again.")
  }
}
