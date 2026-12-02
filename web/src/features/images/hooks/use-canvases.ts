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
import {
  useInfiniteQuery,
  useMutation,
  useQuery,
  useQueryClient,
} from '@tanstack/react-query'

import {
  addCanvasItems,
  clearCanvas,
  deleteCanvas,
  getActiveCanvas,
  getCanvas,
  listCanvases,
  openCanvas,
  removeCanvasItem,
  renameCanvas,
  saveCanvasPositions,
} from '../api'
import {
  type CanvasPositionPatch,
  type ImageCanvas,
  normalizeCanvasQuery,
} from '../lib/image-canvases'
import { imageKeys } from './query-keys'

/** The signed-in user's active canvas (the server creates the first one). */
export function useActiveCanvas(enabled: boolean) {
  return useQuery({
    queryKey: imageKeys.activeCanvas(),
    queryFn: ({ signal }) => getActiveCanvas({ signal }),
    enabled,
    staleTime: 15_000,
    // The canvas panel shows its own error state with a retry.
    meta: { errorToast: false },
  })
}

export function useCanvas(id: string | null) {
  return useQuery({
    queryKey: imageKeys.canvas(id ?? ''),
    queryFn: ({ signal }) => getCanvas(id as string, { signal }),
    enabled: id !== null,
    staleTime: 15_000,
  })
}

/** History: every canvas of the user, newest first, searchable by name. */
export function useCanvasHistory(q: string, enabled: boolean) {
  const search = normalizeCanvasQuery(q)
  return useInfiniteQuery({
    queryKey: imageKeys.canvasList(search),
    initialPageParam: null as string | null,
    queryFn: ({ pageParam, signal }) =>
      listCanvases({ cursor: pageParam, q: search }, { signal }),
    getNextPageParam: (last) => last.nextCursor,
    enabled,
    staleTime: 15_000,
  })
}

/**
 * Canvas writes. Each one refreshes the canvas queries; the active canvas is replaced in the
 * cache straight from the response so the page never shows the old one. Errors carry an
 * `IMAGE_*` code (`IMAGE_CONFLICT`, `IMAGE_CANVAS_FULL`, `IMAGE_CANVAS_LIMIT`) which the caller
 * turns into a message, so there is no automatic toast.
 */
export function useCanvasMutations() {
  const client = useQueryClient()
  const refresh = () =>
    client.invalidateQueries({ queryKey: imageKeys.canvases() })
  const setActive = (canvas: ImageCanvas) => {
    client.setQueryData(imageKeys.activeCanvas(), canvas)
    client.setQueryData(imageKeys.canvas(canvas.id), canvas)
    void refresh()
  }
  const quiet = { meta: { errorToast: false } }

  const clear = useMutation({
    ...quiet,
    mutationFn: (previousCanvasId: string) => clearCanvas(previousCanvasId),
    onSuccess: (result) => setActive(result.canvas),
  })
  const open = useMutation({
    ...quiet,
    mutationFn: (id: string) => openCanvas(id),
    onSuccess: setActive,
  })
  const rename = useMutation({
    ...quiet,
    mutationFn: (args: { id: string; name: string | null; version: number }) =>
      renameCanvas(args.id, args.name, args.version),
    onSuccess: () => refresh(),
  })
  const remove = useMutation({
    ...quiet,
    mutationFn: (id: string) => deleteCanvas(id),
    onSuccess: () => refresh(),
  })
  const addItems = useMutation({
    ...quiet,
    mutationFn: (args: { id: string; refs: readonly string[] }) =>
      addCanvasItems(args.id, args.refs),
    onSuccess: () => refresh(),
  })
  const removeItem = useMutation({
    ...quiet,
    mutationFn: (args: { id: string; ref: string }) =>
      removeCanvasItem(args.id, args.ref),
    onSuccess: () => refresh(),
  })
  const savePositions = useMutation({
    ...quiet,
    mutationFn: (args: {
      id: string
      patches: readonly CanvasPositionPatch[]
      reset?: boolean
    }) => saveCanvasPositions(args.id, args.patches, { reset: args.reset }),
  })

  return { clear, open, rename, remove, addItems, removeItem, savePositions }
}
