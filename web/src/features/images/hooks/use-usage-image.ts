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

import { findImageByRequestId } from '../api'
import { imageKeys } from './query-keys'

/**
 * The viewer's own gallery image made by one usage-log request. Nothing is requested until
 * `enabled` (the log details are open and the entry may have an image); a failed lookup (module
 * off, no session, no such image) simply means there is no link.
 */
export function useUsageImage(requestId: string, enabled: boolean) {
  return useQuery({
    queryKey: imageKeys.byRequest(requestId),
    queryFn: ({ signal }) => findImageByRequestId(requestId, { signal }),
    enabled: enabled && requestId !== '',
    staleTime: 60_000,
    retry: false,
    meta: { errorToast: false },
  })
}
