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
import { useMutation } from '@tanstack/react-query'
import { useTranslation } from 'react-i18next'
import { toast } from 'sonner'

import { fetchImageBlob } from '../api'
import { classifyImageSrc, imageFileName } from '../lib/image-url'
import type { GeneratedImage } from '../types'

function clickDownload(href: string, fileName: string, newTab: boolean) {
  const link = document.createElement('a')
  link.href = href
  link.download = fileName
  link.rel = 'noopener noreferrer'
  if (newTab) link.target = '_blank'
  document.body.append(link)
  link.click()
  link.remove()
}

/**
 * Saves an image as `image-{id}.{ext}` (never a name made from the prompt). Our own files need
 * the session's Bearer token, so they are fetched as a blob and saved from a short-lived object
 * URL; showcase files are plain addresses. An address `SafeImage` would refuse is refused here
 * too. A failure is one toast that says nothing about the image or its prompt.
 */
export function useImageDownload(hosts: readonly string[]) {
  const { t } = useTranslation()
  return useMutation({
    meta: { errorToast: false },
    mutationFn: async (image: GeneratedImage) => {
      const kind = classifyImageSrc(image.url, hosts)
      const fileName = imageFileName(image)
      if (kind === 'blocked') throw new Error('blocked image address')
      if (kind === 'direct') {
        clickDownload(image.url, fileName, !image.url.startsWith('/'))
        return
      }
      const blob = await fetchImageBlob(image.url)
      if (!blob.type.startsWith('image/')) throw new Error('not an image')
      const objectUrl = URL.createObjectURL(blob)
      try {
        clickDownload(objectUrl, fileName, false)
      } finally {
        setTimeout(() => URL.revokeObjectURL(objectUrl), 0)
      }
    },
    onError: () => toast.error(t("Couldn't download the image")),
  })
}
