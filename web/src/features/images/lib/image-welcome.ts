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

/**
 * How many whole images the balance buys at one image's price, rounded down, for the "about N
 * images" line. `null` when the price is unknown: the line then shows the balance only (never a
 * made-up number). Both amounts are in the same USD credit units.
 */
export function imagesAffordable(
  balanceUsd: number,
  perImageUsd: number | null
): number | null {
  if (
    perImageUsd === null ||
    !Number.isFinite(perImageUsd) ||
    perImageUsd <= 0
  ) {
    return null
  }
  if (!Number.isFinite(balanceUsd) || balanceUsd <= 0) return 0
  // Absorbs float noise: 3 / 0.1 is 29.999999999999996 and must still count 30 images.
  return Math.floor(balanceUsd / perImageUsd + 1e-9)
}
