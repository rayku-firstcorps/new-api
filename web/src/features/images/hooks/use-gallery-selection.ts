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
import { useCallback, useMemo, useState } from 'react'

import type { GeneratedImage } from '../types'

/**
 * Select mode of My images. The selection only ever holds images that are still in the loaded
 * list (a deleted or filtered-out card drops out by itself), and leaving the mode clears it.
 */
export function useGallerySelection(images: readonly GeneratedImage[]) {
  const [selecting, setSelecting] = useState(false)
  const [picked, setPicked] = useState<ReadonlySet<string>>(new Set())

  const selected = useMemo(() => {
    const loaded = new Set(images.map((img) => img.id))
    return new Set([...picked].filter((id) => loaded.has(id)))
  }, [picked, images])

  const toggle = useCallback((id: string) => {
    setPicked((current) => {
      const next = new Set(current)
      if (!next.delete(id)) next.add(id)
      return next
    })
  }, [])

  const reset = useCallback(() => {
    setSelecting(false)
    setPicked(new Set())
  }, [])

  const toggleSelecting = useCallback(() => {
    setSelecting((on) => !on)
    setPicked(new Set())
  }, [])

  const selectAll = useCallback(
    () => setPicked(new Set(images.map((img) => img.id))),
    [images]
  )

  return { selecting, selected, toggle, reset, toggleSelecting, selectAll }
}
