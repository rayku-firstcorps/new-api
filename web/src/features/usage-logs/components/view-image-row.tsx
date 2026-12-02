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
import { Link } from '@tanstack/react-router'
import { ArrowRight } from 'lucide-react'
import { useTranslation } from 'react-i18next'

import { IMAGES_PATHS } from '@/features/images/constants'
import { useUsageImage } from '@/features/images/hooks/use-usage-image'
import {
  galleryImageSearch,
  mayHaveGalleryImage,
} from '@/features/images/lib/usage-link'
import { useAuthStore } from '@/stores/auth-store'

import { DetailRow } from './dialogs/log-detail-layout'

export type ViewImageRowProps = {
  logType: number
  logUserId: number
  requestId: string
  /** `other.request_path` of the log entry. */
  requestPath: string | undefined
  /** The details dialog is open: only then is anything requested. */
  open: boolean
}

/**
 * The "View image" row of a usage-log detail view: shown only for the viewer's own image
 * generation or edit requests whose image still exists in the gallery. The lookup runs when the
 * details are opened, never for the log list, and an administrator looking at another user's log
 * gets nothing (images are private to their owner).
 */
export function ViewImageRow(props: ViewImageRowProps) {
  const { t } = useTranslation()
  const viewerId = useAuthStore((s) => s.auth.user?.id ?? null)
  const eligible = mayHaveGalleryImage({
    logType: props.logType,
    logUserId: props.logUserId,
    viewerId,
    requestPath: props.requestPath,
    requestId: props.requestId,
  })
  const found = useUsageImage(props.requestId, props.open && eligible)
  const search = found.data ? galleryImageSearch(found.data.id) : null
  if (!eligible || !search) return null

  return (
    <DetailRow
      label={t('Image')}
      value={
        <Link
          to={IMAGES_PATHS.gallery}
          search={search}
          className='text-primary inline-flex items-center gap-1 font-medium underline-offset-4 hover:underline'
        >
          {t('View image')}
          <ArrowRight aria-hidden='true' className='size-3.5' />
        </Link>
      }
    />
  )
}
