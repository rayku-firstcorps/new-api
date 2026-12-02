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
export const RECOMMENDED_START_VALUES = [
  'none',
  'images',
  'playground',
  'coding',
  'api',
] as const

export type RecommendedStart = (typeof RECOMMENDED_START_VALUES)[number]

/** English label keys, translated at the call site. */
const RECOMMENDED_START_LABELS: Record<RecommendedStart, string> = {
  none: 'No recommendation',
  images: 'Gallery',
  playground: 'Playground',
  coding: 'AI coding client',
  api: 'API',
}

export function getRecommendedStartLabel(value: RecommendedStart): string {
  return RECOMMENDED_START_LABELS[value]
}

/** Unknown, missing or non-string values read as "none". */
export function normalizeRecommendedStart(value: unknown): RecommendedStart {
  return RECOMMENDED_START_VALUES.find((item) => item === value) ?? 'none'
}
