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

import { IMAGE_MAX_SOURCES } from '../../constants'
import type { CanvasLinkFailure } from '../../hooks/use-canvas-images'

/** Why a link did not happen, in words. Never contains a prompt (it is shown in toasts). */
export function linkFailureText(
  t: TFunction,
  error: CanvasLinkFailure
): string {
  switch (error) {
    case 'link_self':
      return t("An image can't be linked to itself.")
    case 'link_exists':
      return t('These two images are already linked.')
    case 'link_cycle':
      return t(
        'That link would make a loop: the other image already comes from this one.'
      )
    case 'link_limit':
      return t('An image can have at most {{count}} sources.', {
        count: IMAGE_MAX_SOURCES,
      })
    case 'link_missing':
      return t('One of these images is no longer available.')
    default:
      return t("Couldn't change the link. Nothing was changed.")
  }
}
