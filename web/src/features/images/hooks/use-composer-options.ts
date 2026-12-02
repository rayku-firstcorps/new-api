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
import { useMemo } from 'react'

import type { ImageModelConfig, ImageStudioConfig } from '../types'

/**
 * What the composer offers. Every request runs in the one group an admin bound for Images, so
 * there is nothing to choose: the models are the server's list for that group (`config.models`)
 * and the estimate uses the group's ratio from the same response.
 */
export function useComposerOptions(args: { config: ImageStudioConfig | null }) {
  const config = args.config
  const models: ImageModelConfig[] = useMemo(
    () => config?.models ?? [],
    [config]
  )
  return {
    models,
    loading: config === null,
    /** An admin has bound a group for Images; without one generating and editing are blocked. */
    configured: config?.generationConfigured ?? true,
    /** The bound group's price ratio, or `null` while unknown. */
    groupRatio: config?.groupRatio ?? null,
  }
}
