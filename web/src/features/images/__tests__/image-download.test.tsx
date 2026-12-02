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
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { act, renderHook, waitFor } from '@testing-library/react'
import type { ReactNode } from 'react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

import { api } from '@/lib/api'

import { useImageDownload } from '../hooks/use-image-download'
import type { GeneratedImage } from '../types'

const sonner = vi.hoisted(() => ({ toast: { error: vi.fn() } }))
vi.mock('sonner', () => sonner)

const ID = 'img_abcdefghij0123456789'

const image = (url: string, format: GeneratedImage['format'] = 'webp') =>
  ({
    id: ID,
    prompt: 'A secret prompt that must never name a file',
    format,
    url,
  }) as GeneratedImage

function setup() {
  const client = new QueryClient({
    defaultOptions: { mutations: { retry: false } },
  })
  const wrapper = ({ children }: { children: ReactNode }) => (
    <QueryClientProvider client={client}>{children}</QueryClientProvider>
  )
  return renderHook(() => useImageDownload(['cdn.example.com']), { wrapper })
}

let clicked: { href: string; download: string; target: string }[]

beforeEach(() => {
  clicked = []
  vi.spyOn(HTMLAnchorElement.prototype, 'click').mockImplementation(function (
    this: HTMLAnchorElement
  ) {
    clicked.push({
      href: this.href,
      download: this.download,
      target: this.target,
    })
  })
  URL.createObjectURL = vi.fn(() => 'blob:test/1')
  URL.revokeObjectURL = vi.fn()
})

afterEach(() => vi.restoreAllMocks())

describe('useImageDownload', () => {
  it('fetches a private file through the client and saves it as image-{id}.{ext}', async () => {
    const get = vi.spyOn(api, 'get').mockResolvedValue({
      data: new Blob(['x'], { type: 'image/png' }),
    })
    const { result } = setup()
    await act(() =>
      result.current.mutateAsync(image(`/api/images/${ID}/file`, 'png'))
    )
    expect(get.mock.calls[0][0]).toBe(`/api/images/${ID}/file`)
    expect(get.mock.calls[0][1]).toMatchObject({ responseType: 'blob' })
    expect(clicked).toEqual([
      { href: 'blob:test/1', download: `image-${ID}.png`, target: '' },
    ])
  })

  it('saves a same-site showcase file directly, without a request', async () => {
    const get = vi.spyOn(api, 'get')
    const { result } = setup()
    await act(() =>
      result.current.mutateAsync(image('/image-samples/harbour.webp'))
    )
    expect(get).not.toHaveBeenCalled()
    expect(clicked[0]).toMatchObject({
      download: `image-${ID}.webp`,
      target: '',
    })
  })

  it('opens an allow-listed https host in a new tab instead of saving it', async () => {
    const { result } = setup()
    await act(() =>
      result.current.mutateAsync(image('https://cdn.example.com/a.webp'))
    )
    expect(clicked[0].target).toBe('_blank')
  })

  it('refuses an address SafeImage would refuse and says so once', async () => {
    const get = vi.spyOn(api, 'get')
    const { result } = setup()
    result.current.mutate(image('https://evil.example/a.webp'))
    await waitFor(() =>
      expect(sonner.toast.error).toHaveBeenCalledWith(
        "Couldn't download the image"
      )
    )
    expect(get).not.toHaveBeenCalled()
    expect(clicked).toHaveLength(0)
  })

  it('refuses a private response that is not an image', async () => {
    vi.spyOn(api, 'get').mockResolvedValue({
      data: new Blob(['<html>'], { type: 'text/html' }),
    })
    const { result } = setup()
    result.current.mutate(image(`/api/images/${ID}/file`, 'png'))
    await waitFor(() => expect(sonner.toast.error).toHaveBeenCalled())
    expect(clicked).toHaveLength(0)
  })
})
