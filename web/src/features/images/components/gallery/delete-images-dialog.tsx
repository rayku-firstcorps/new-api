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
import { useTranslation } from 'react-i18next'

import { ConfirmDialog } from '@/components/confirm-dialog'

/** Confirms deleting own images (one from the popup, or the whole selection). */
export function DeleteImagesDialog(props: {
  /** The images to delete; `null` = closed. */
  ids: readonly string[] | null
  pending: boolean
  onConfirm: () => void
  onCancel: () => void
}) {
  const { t } = useTranslation()
  const count = props.ids?.length ?? 0
  return (
    <ConfirmDialog
      open={props.ids !== null}
      onOpenChange={(open) => {
        if (!open) props.onCancel()
      }}
      destructive
      isLoading={props.pending}
      title={t('Delete {{count}} image(s)?', { count })}
      desc={t(
        "This can't be undone. Credits already spent on these images are not refunded."
      )}
      confirmText={t('Delete')}
      handleConfirm={props.onConfirm}
    />
  )
}
