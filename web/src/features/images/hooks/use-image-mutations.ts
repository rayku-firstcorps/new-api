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
  useMutation,
  useQueryClient,
  type InfiniteData,
  type QueryClient,
  type QueryKey,
} from '@tanstack/react-query'

import { deleteImages, setImageFavorite, uploadImage } from '../api'
import { patchImageInPages, removeImagesFromPages } from '../lib/image-cache'
import type { GeneratedImage, ImagePage } from '../types'
import { imageKeys } from './query-keys'

type Pages = InfiniteData<ImagePage, unknown>
type Snapshot = [QueryKey, unknown][]

const isPages = (data: unknown): data is Pages =>
  typeof data === 'object' && data !== null && 'pages' in data

/** Applies `edit` to every cached library entry (pages, ref lookups, one image) and returns the previous values for rollback. */
function editLibraryCaches(
  client: QueryClient,
  edit: {
    pages: (data: Pages) => Pages | undefined
    image: (img: GeneratedImage) => GeneratedImage | null
  }
): Snapshot {
  const snapshot = client.getQueriesData({ queryKey: imageKeys.library() })
  for (const [key, data] of snapshot) {
    if (isPages(data)) {
      client.setQueryData(key, edit.pages(data))
    } else if (Array.isArray(data)) {
      client.setQueryData(
        key,
        (data as GeneratedImage[]).flatMap((img) => edit.image(img) ?? [])
      )
    }
  }
  return snapshot
}

function restore(client: QueryClient, snapshot: Snapshot | undefined) {
  for (const [key, data] of snapshot ?? []) client.setQueryData(key, data)
}

/** Favourite on / off: the card flips at once and rolls back when the request fails. */
export function useToggleFavorite() {
  const client = useQueryClient()
  return useMutation({
    mutationFn: (args: { id: string; favorite: boolean }) =>
      setImageFavorite(args.id, args.favorite),
    onMutate: async (args) => {
      await client.cancelQueries({ queryKey: imageKeys.library() })
      return editLibraryCaches(client, {
        pages: (data) =>
          patchImageInPages(data, args.id, { favorite: args.favorite }),
        image: (img) =>
          img.id === args.id ? { ...img, favorite: args.favorite } : img,
      })
    },
    onError: (_error, _args, snapshot) => restore(client, snapshot),
    onSettled: () =>
      client.invalidateQueries({ queryKey: imageKeys.library() }),
  })
}

/** Deletes images (own images only); the cards leave the lists at once and come back on failure. */
export function useDeleteImages() {
  const client = useQueryClient()
  return useMutation({
    mutationFn: (ids: readonly string[]) => deleteImages(ids),
    onMutate: async (ids) => {
      const gone = new Set(ids)
      await client.cancelQueries({ queryKey: imageKeys.library() })
      return editLibraryCaches(client, {
        pages: (data) => removeImagesFromPages(data, gone),
        image: (img) => (gone.has(img.id) ? null : img),
      })
    },
    onError: (_error, _ids, snapshot) => restore(client, snapshot),
    onSettled: () => {
      // Links and canvas members of a deleted image are removed by the server.
      void client.invalidateQueries({ queryKey: imageKeys.library() })
      void client.invalidateQueries({ queryKey: [...imageKeys.all, 'links'] })
      void client.invalidateQueries({ queryKey: imageKeys.canvases() })
    },
  })
}

/** Uploads a source image (validated by magic bytes first); the result is a library image. */
export function useUploadImage() {
  const client = useQueryClient()
  return useMutation({
    mutationFn: (args: { file: Blob; fileName: string }) =>
      uploadImage(args.file, args.fileName),
    onSuccess: () =>
      client.invalidateQueries({ queryKey: imageKeys.library() }),
  })
}
