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

import type { ImageFailureReason } from '../../types'

/**
 * The sentence for a failed job. A timeout, an interruption, a storage error and an unusable
 * answer may already have been billed, so those point at the usage log instead of inviting a
 * second charge. Never contains the prompt.
 */
export function failureCopy(
  t: TFunction,
  reason: ImageFailureReason | null
): string {
  switch (reason) {
    case 'content_policy':
      return t(
        'The request was blocked by the content policy. Edit the prompt and try again.'
      )
    case 'quota_insufficient':
      return t('Not enough credits to finish this request.')
    case 'upstream_error':
      return t('The image service returned an error. You can try again.')
    case 'timeout':
      return t(
        'The request took too long. It may still have been charged, so check your usage log before trying again.'
      )
    case 'storage_error':
      return t(
        'The image was made but could not be saved. It may have been charged, so check your usage log.'
      )
    case 'interrupted':
      return t(
        'The request was interrupted. It may have been charged, so check your usage log.'
      )
    case 'invalid_response':
      return t(
        "The image service sent an answer we couldn't use. Check your usage log to see whether you were charged."
      )
    case 'source_unavailable':
      return t(
        'The source image could not be read, so nothing was sent. Pick the image again and try again.'
      )
    case 'model_unavailable':
      return t(
        'This model is not available right now. Nothing was charged. Ask an administrator to set its price, or pick another model.'
      )
    default:
      return t('The request failed.')
  }
}
