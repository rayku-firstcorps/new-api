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
import type { PromotionFunnel, PromotionStartChoices } from '../types'

/** "12.5%", or an em dash when there is nothing to divide by. */
export function formatFunnelRate(
  numerator: number | undefined,
  denominator: number | undefined
): string {
  if (!denominator || denominator <= 0 || numerator == null) return '—'
  const rate = (numerator / denominator) * 100
  return `${Number.isInteger(rate) ? rate : rate.toFixed(1)}%`
}

/** "3 (12%)", or an em dash when the denominator is 0 or the funnel is unknown. */
export function formatFunnelCount(
  count: number | undefined,
  denominator: number | undefined
): string {
  if (count == null) return '—'
  if (!denominator || denominator <= 0) return String(count)
  return `${count} (${formatFunnelRate(count, denominator)})`
}

export type StartChoiceKey = keyof PromotionStartChoices

/** Display order and English label keys of the start choices. */
export const START_CHOICE_ROWS: ReadonlyArray<{
  key: StartChoiceKey
  label: string
}> = [
  { key: 'images', label: 'Gallery' },
  { key: 'playground', label: 'Playground' },
  { key: 'coding', label: 'AI coding client' },
  { key: 'api', label: 'API' },
  { key: 'skipped', label: 'Skipped' },
  { key: 'none', label: 'No choice yet' },
]

export interface StartChoiceRow {
  key: StartChoiceKey
  label: string
  count: number
  /** "—" while there are no registrations. */
  share: string
}

export function buildStartChoiceRows(
  funnel: Pick<PromotionFunnel, 'registrations' | 'start_choices'>
): StartChoiceRow[] {
  return START_CHOICE_ROWS.map((row) => {
    const count = funnel.start_choices?.[row.key] ?? 0
    return {
      key: row.key,
      label: row.label,
      count,
      share: formatFunnelRate(count, funnel.registrations),
    }
  })
}
