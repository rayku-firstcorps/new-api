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
import { useTranslation } from 'react-i18next'
import { toast } from 'sonner'

import { handleServerError } from '@/lib/handle-server-error'

import { useDeleteImages } from './use-image-mutations'

/**
 * The delete flow of the gallery: a confirmation first (ids are held here until the user says
 * yes), then one request. The cards leave the lists at once and come back if it fails; a failure
 * is one toast with the server's reason. `onDeleted` runs after a success with the removed ids.
 */
export function useGalleryDelete(
  onDeleted: (gone: ReadonlySet<string>) => void
) {
  const { t } = useTranslation()
  const [ids, setIds] = useState<readonly string[] | null>(null)
  const mutation = useDeleteImages()
  const { mutate } = mutation

  const cancel = useCallback(() => setIds(null), [])
  const confirm = useCallback(() => {
    if (!ids) return
    mutate(ids, {
      onSuccess: () => {
        toast.success(t('{{count}} image(s) deleted', { count: ids.length }))
        onDeleted(new Set(ids))
      },
      onError: (error) =>
        handleServerError(error, t("Couldn't delete the images")),
      onSettled: () => setIds(null),
    })
  }, [ids, mutate, onDeleted, t])

  return { ids, request: setIds, cancel, confirm, pending: mutation.isPending }
}
