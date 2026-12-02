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
import { useCallback, useEffect, useState } from 'react'

import { COMPOSER_WIDE_MIN_PX } from '../constants'

/**
 * Whether the composer is laid out wide, from its OWN width (not the viewport): the same panel is
 * narrow in the studio's left column and wide on a single-column phone-landscape / tablet page.
 * It uses a `ResizeObserver` rather than CSS container queries because `container-type` would
 * re-anchor the fixed-position dropdowns of shared components. Returns the callback ref to put on
 * the panel's wrapper.
 */
export function useWideLayout(): [(node: HTMLElement | null) => void, boolean] {
  const [node, setNode] = useState<HTMLElement | null>(null)
  const [wide, setWide] = useState(false)
  const ref = useCallback((el: HTMLElement | null) => setNode(el), [])

  useEffect(() => {
    if (!node) return
    setWide(node.getBoundingClientRect().width >= COMPOSER_WIDE_MIN_PX)
    if (typeof ResizeObserver === 'undefined') return
    const observer = new ResizeObserver(([entry]) => {
      if (entry) setWide(entry.contentRect.width >= COMPOSER_WIDE_MIN_PX)
    })
    observer.observe(node)
    return () => observer.disconnect()
  }, [node])

  return [ref, wide]
}
