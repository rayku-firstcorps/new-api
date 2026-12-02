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

import { getImageConfig } from '../api'
import { isModuleUnavailable } from '../lib/errors'
import { imageKeys } from './query-keys'

/**
 * `GET /api/images/config`: models, limits and showcase hosts. The module switch lives on the
 * server, so a 403 / 404 means "not available" (`unavailable`), which the pages turn into the
 * regular not-found page instead of an error toast.
 */
export function useImageConfig() {
  const query = useQuery({
    queryKey: imageKeys.config(),
    queryFn: ({ signal }) => getImageConfig({ signal }),
    staleTime: 60_000,
    retry: (count, error) => !isModuleUnavailable(error) && count < 2,
    meta: { errorToast: false },
  })
  return {
    config: query.data ?? null,
    isLoading: query.isLoading,
    isError: query.isError,
    unavailable: query.isError && isModuleUnavailable(query.error),
    refetch: query.refetch,
  }
}
