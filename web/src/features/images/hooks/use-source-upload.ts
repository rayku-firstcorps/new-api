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
import { useCallback, useEffect, useRef, useState } from 'react'

import { imageErrorCode } from '../lib/errors'
import { IMAGE_SNIFF_BYTES, validateImageUpload } from '../lib/image-upload'
import { useUploadImage } from './use-image-mutations'

export type SourceUploadError =
  | 'source_type'
  | 'source_too_large'
  | 'upload_failed'

export type SourceUpload = {
  status: 'idle' | 'checking' | 'uploading' | 'ready' | 'error'
  /** Object URL of the chosen file; the one image the page shows without `SafeImage`. */
  previewUrl: string | null
  /** The uploaded library image (`img_…`) once the upload finished. */
  imageId: string | null
  error: SourceUploadError | null
}

const IDLE: SourceUpload = {
  status: 'idle',
  previewUrl: null,
  imageId: null,
  error: null,
}

/**
 * The composer's source-image upload. The file is checked by its magic bytes and size before
 * anything is sent (PNG, JPEG or WebP; never the name or declared type), then uploaded to the
 * library; its id becomes the edit source. The preview is a single object URL that is revoked when
 * the file is replaced, removed or the composer unmounts. The file name is not sent or shown.
 */
export function useSourceUpload(args: {
  maxBytes: number
  onUploaded: (imageId: string) => void
  onCleared: () => void
}) {
  const { maxBytes, onUploaded, onCleared } = args
  const { mutateAsync: uploadAsync } = useUploadImage()
  const [state, setState] = useState<SourceUpload>(IDLE)
  const urlRef = useRef<string | null>(null)
  const runRef = useRef(0)

  const release = useCallback(() => {
    if (urlRef.current) URL.revokeObjectURL(urlRef.current)
    urlRef.current = null
  }, [])
  useEffect(() => release, [release])

  const select = useCallback(
    async (file: File) => {
      const run = ++runRef.current
      release()
      setState({ ...IDLE, status: 'checking' })
      const head = new Uint8Array(
        await file.slice(0, IMAGE_SNIFF_BYTES).arrayBuffer()
      )
      const checked = validateImageUpload({ head, bytes: file.size, maxBytes })
      if (run !== runRef.current) return
      if (!checked.ok) {
        setState({ ...IDLE, status: 'error', error: checked.error })
        return
      }
      const previewUrl = URL.createObjectURL(file)
      urlRef.current = previewUrl
      setState({ ...IDLE, status: 'uploading', previewUrl })
      try {
        const image = await uploadAsync({ file, fileName: 'source' })
        if (run !== runRef.current) return
        setState({
          status: 'ready',
          previewUrl,
          imageId: image.id,
          error: null,
        })
        onUploaded(image.id)
      } catch (error) {
        if (run !== runRef.current) return
        release()
        const code = imageErrorCode(error)
        let reason: SourceUploadError = 'upload_failed'
        if (code === 'IMAGE_UNSUPPORTED_FILE') reason = 'source_type'
        if (code === 'IMAGE_FILE_TOO_LARGE') reason = 'source_too_large'
        setState({ ...IDLE, status: 'error', error: reason })
      }
    },
    [maxBytes, onUploaded, release, uploadAsync]
  )

  const clear = useCallback(() => {
    runRef.current += 1
    release()
    setState(IDLE)
    onCleared()
  }, [onCleared, release])

  return { state, select, clear }
}
