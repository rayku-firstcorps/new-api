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
import { useQuery } from '@tanstack/react-query'

import { getEnabledModels } from '@/features/channels/api'
import { getGroups } from '@/features/users/api'
import { requireServerSuccess } from '@/lib/server-error-message'

import { getImageStorageStatus, getUnpricedImageModels } from '../api'

export const imageStudioKeys = {
  storageStatus: ['image-studio', 'storage-status'] as const,
  enabledModels: ['image-studio', 'enabled-models'] as const,
  unpricedModels: ['image-studio', 'unpriced-models'] as const,
  groups: ['image-studio', 'groups'] as const,
}

/** Whether the write-only S3 secret is set (the options list never returns it). */
export function useImageStorageStatus() {
  return useQuery({
    queryKey: imageStudioKeys.storageStatus,
    queryFn: getImageStorageStatus,
    staleTime: 0,
    meta: { errorToast: false },
  })
}

/** Suggestions for the model picker; failing to load them must not block editing. */
export function useEnabledModelNames() {
  return useQuery({
    queryKey: imageStudioKeys.enabledModels,
    queryFn: async () => requireServerSuccess(await getEnabledModels()),
    select: (response) => response.data ?? [],
    staleTime: 5 * 60 * 1000,
    meta: { errorToast: false },
  })
}

/** Saved image models without a price; failing to load it only hides the warning. */
export function useUnpricedImageModels() {
  return useQuery({
    queryKey: imageStudioKeys.unpricedModels,
    queryFn: getUnpricedImageModels,
    staleTime: 0,
    meta: { errorToast: false },
  })
}

/** Every group of the system, for the "Group for Images" choice; sorted, never fails the page. */
export function useSystemGroups() {
  return useQuery({
    queryKey: imageStudioKeys.groups,
    queryFn: async () => requireServerSuccess(await getGroups()),
    select: (response) => [...(response.data ?? [])].sort(),
    staleTime: 60_000,
    meta: { errorToast: false },
  })
}
