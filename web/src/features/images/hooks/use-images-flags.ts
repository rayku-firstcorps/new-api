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
import { useCallback, useMemo } from 'react'

import { useAuthStore } from '@/stores/auth-store'

import { updateImagesFlags } from '../api'
import {
  IMAGES_FLAG_KEYS,
  NO_IMAGES_FLAGS,
  readImagesFlags,
  withImagesFlag,
  writeLocalImagesFlag,
  type ImagesFlagName,
} from '../lib/image-onboarding'

/**
 * The one-time flags of the image pages. `mark` sets a flag everywhere at once: the per-user
 * local cache first (a refresh never brings the panel back), the in-memory user next (the UI
 * reacts now) and the server last. A failed save is ignored on purpose: the cache already holds
 * the choice and nothing here is worth a toast.
 */
export function useImagesFlags() {
  const user = useAuthStore((s) => s.auth.user)
  const flags = useMemo(
    () => (user ? readImagesFlags(user) : NO_IMAGES_FLAGS),
    [user]
  )

  const mark = useCallback(async (name: ImagesFlagName) => {
    const { user: current, setUser } = useAuthStore.getState().auth
    if (!current) return
    writeLocalImagesFlag(current.id, name)
    setUser({ ...current, setting: withImagesFlag(current.setting, name) })
    try {
      await updateImagesFlags({ [IMAGES_FLAG_KEYS[name]]: true })
    } catch {
      // See above.
    }
  }, [])

  return { flags, mark, ready: user !== null }
}
