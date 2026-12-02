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
import { splitUrlLines } from './validation'

/** Comma-separated tag text to the JSON array string the API stores. */
export function tagsToJson(text: string): string {
  const tags = text
    .split(',')
    .map((tag) => tag.trim())
    .filter(Boolean)
  return JSON.stringify(tags)
}

/** The stored JSON array string back to comma-separated text (unparsable text is kept as is). */
export function jsonToTagsText(json: string): string {
  if (!json) return ''
  try {
    const arr = JSON.parse(json) as string[]
    return arr.join(', ')
  } catch {
    return json
  }
}

/** One URL per line to the JSON array string the API stores (blank lines and duplicates dropped). */
export function urlsToJson(text: string): string {
  return JSON.stringify(splitUrlLines(text))
}

/** The stored JSON array string back to one URL per line. */
export function jsonToUrlsText(json: string): string {
  if (!json) return ''
  try {
    const arr = JSON.parse(json) as string[]
    return arr.join('\n')
  } catch {
    return json
  }
}
