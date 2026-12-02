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
import type { ImageQuery } from '../types'

/**
 * One key hierarchy for every images query, so a mutation can invalidate a whole family
 * (`['images', 'library']` covers every page of every filter). Prompts never go into a key: the
 * gallery search text is the only free text, and it is already in the URL.
 */
export const imageKeys = {
  all: ['images'] as const,
  config: () => [...imageKeys.all, 'config'] as const,
  library: () => [...imageKeys.all, 'library'] as const,
  list: (query: ImageQuery) => [...imageKeys.library(), 'list', query] as const,
  byRefs: (refs: readonly string[]) =>
    [...imageKeys.library(), 'refs', [...refs]] as const,
  detail: (ref: string) => [...imageKeys.library(), 'detail', ref] as const,
  byRequest: (requestId: string) =>
    [...imageKeys.library(), 'request', requestId] as const,
  links: (refs: readonly string[]) =>
    [...imageKeys.all, 'links', [...refs]] as const,
  jobs: () => [...imageKeys.all, 'jobs'] as const,
  activeJobs: () => [...imageKeys.jobs(), 'active'] as const,
  job: (id: string) => [...imageKeys.jobs(), id] as const,
  canvases: () => [...imageKeys.all, 'canvases'] as const,
  activeCanvas: () => [...imageKeys.canvases(), 'active'] as const,
  canvasList: (q: string) => [...imageKeys.canvases(), 'list', q] as const,
  canvas: (id: string) => [...imageKeys.canvases(), id] as const,
  blob: (path: string) => [...imageKeys.all, 'blob', path] as const,
  groups: () => [...imageKeys.all, 'groups'] as const,
  groupModels: (group: string) =>
    [...imageKeys.all, 'group-models', group] as const,
  pricing: () => [...imageKeys.all, 'pricing'] as const,
  hasOwn: () => [...imageKeys.library(), 'has-own'] as const,
  monthSummary: (from: number) =>
    [...imageKeys.library(), 'month-summary', from] as const,
  subscriptionQuota: () => [...imageKeys.all, 'subscription-quota'] as const,
}
