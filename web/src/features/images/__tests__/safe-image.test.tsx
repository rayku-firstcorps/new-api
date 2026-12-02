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
import { act, render, screen, waitFor } from '@testing-library/react'
import { AxiosError } from 'axios'
import type { ReactNode } from 'react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

import { api } from '@/lib/api'

import { SafeImage } from '../components/shared/safe-image'
import { IMAGE_BLOB_CONCURRENCY } from '../constants'

const ID = 'img_abcdefghij0123456789'
const HOSTS = ['cdn.example.com']

function renderWithQuery(ui: ReactNode) {
  const client = new QueryClient({
    defaultOptions: { queries: { retry: false } },
  })
  return render(<QueryClientProvider client={client}>{ui}</QueryClientProvider>)
}

const png = () =>
  new Blob([new Uint8Array([0x89, 0x50, 0x4e, 0x47])], { type: 'image/png' })

function image(src: string, loading: 'lazy' | 'eager' = 'eager') {
  return (
    <SafeImage
      src={src}
      hosts={HOSTS}
      alt='A red kite'
      width={1024}
      height={1024}
      loading={loading}
    />
  )
}

let created: string[]
let revoked: string[]

beforeEach(() => {
  created = []
  revoked = []
  URL.createObjectURL = vi.fn(() => {
    const url = `blob:test/${created.length + 1}`
    created.push(url)
    return url
  })
  URL.revokeObjectURL = vi.fn((url: string) => {
    revoked.push(url)
  })
})

afterEach(() => {
  vi.unstubAllGlobals()
})

describe('SafeImage: addresses that are never requested', () => {
  it('shows "Image unavailable" and makes no request for a blocked address', () => {
    const get = vi.spyOn(api, 'get')
    renderWithQuery(image('https://evil.example/a.webp'))
    expect(
      screen.getByRole('img', { name: /Image unavailable/ })
    ).toBeInTheDocument()
    expect(document.querySelector('img')).toBeNull()
    expect(get).not.toHaveBeenCalled()
  })

  it.each([
    'javascript:alert(1)',
    'data:image/svg+xml;base64,PHN2Zz4=',
    'blob:https://x.test/1',
    '',
  ])('blocks %j', (src) => {
    const get = vi.spyOn(api, 'get')
    renderWithQuery(image(src))
    expect(
      screen.getByRole('img', { name: /Image unavailable/ })
    ).toBeInTheDocument()
    expect(get).not.toHaveBeenCalled()
  })
})

describe('SafeImage: showcase images', () => {
  it('renders an allow-listed address as a plain img without referrer and without a request', () => {
    const get = vi.spyOn(api, 'get')
    renderWithQuery(image('/image-samples/01-lighthouse-dusk.webp'))
    const img = document.querySelector('img')
    expect(img).toHaveAttribute('src', '/image-samples/01-lighthouse-dusk.webp')
    expect(img).toHaveAttribute('referrerpolicy', 'no-referrer')
    expect(img).toHaveAttribute('decoding', 'async')
    expect(img).toHaveAttribute('width', '1024')
    expect(get).not.toHaveBeenCalled()
  })

  it('falls back to "Image unavailable" when the file fails to load', () => {
    renderWithQuery(image('https://cdn.example.com/a.webp'))
    act(() => {
      document.querySelector('img')?.dispatchEvent(new Event('error'))
    })
    expect(
      screen.getByRole('img', { name: /Image unavailable/ })
    ).toBeInTheDocument()
  })
})

describe('SafeImage: private images', () => {
  it('fetches the file as a blob through the shared client and shows the object URL', async () => {
    const get = vi.spyOn(api, 'get').mockResolvedValue({ data: png() })
    renderWithQuery(image(`/api/images/${ID}/thumb`))

    await waitFor(() => expect(document.querySelector('img')).not.toBeNull())
    expect(document.querySelector('img')).toHaveAttribute('src', created[0])
    expect(get).toHaveBeenCalledTimes(1)
    expect(get.mock.calls[0][0]).toBe(`/api/images/${ID}/thumb`)
    expect(get.mock.calls[0][1]).toMatchObject({
      responseType: 'blob',
      skipErrorHandler: true,
    })
  })

  it('revokes the object URL when the image goes away', async () => {
    vi.spyOn(api, 'get').mockResolvedValue({ data: png() })
    const view = renderWithQuery(image(`/api/images/${ID}/thumb`))
    await waitFor(() => expect(created).toHaveLength(1))
    view.unmount()
    expect(revoked).toEqual([created[0]])
  })

  it('shows "Image unavailable" on a 403 or 404 without an error toast', async () => {
    for (const status of [403, 404]) {
      const error = new AxiosError('nope')
      error.response = {
        status,
        data: {},
        statusText: '',
        headers: {},
        config: {} as never,
      }
      vi.spyOn(api, 'get').mockRejectedValue(error)
      const view = renderWithQuery(image(`/api/images/${ID}/file`))
      expect(
        await screen.findByRole('img', { name: /Image unavailable/ })
      ).toBeInTheDocument()
      view.unmount()
    }
  })

  it('rejects a response that is not an image', async () => {
    vi.spyOn(api, 'get').mockResolvedValue({
      data: new Blob(['{"success":false}'], { type: 'application/json' }),
    })
    renderWithQuery(image(`/api/images/${ID}/file`))
    expect(
      await screen.findByRole('img', { name: /Image unavailable/ })
    ).toBeInTheDocument()
    expect(created).toHaveLength(0)
  })

  it('waits until the image is near the viewport before requesting it', async () => {
    let notify: (
      entries: Partial<IntersectionObserverEntry>[]
    ) => void = () => {}
    class FakeObserver {
      constructor(cb: IntersectionObserverCallback) {
        notify = (entries) =>
          cb(
            entries as IntersectionObserverEntry[],
            this as unknown as IntersectionObserver
          )
      }
      observe() {}
      disconnect() {}
      unobserve() {}
    }
    vi.stubGlobal('IntersectionObserver', FakeObserver)
    const get = vi.spyOn(api, 'get').mockResolvedValue({ data: png() })

    renderWithQuery(image(`/api/images/${ID}/thumb`, 'lazy'))
    expect(get).not.toHaveBeenCalled()

    act(() => notify([{ isIntersecting: true }]))
    await waitFor(() => expect(get).toHaveBeenCalledTimes(1))
  })

  it('never has more than the capped number of private requests in flight', async () => {
    const gates: (() => void)[] = []
    const get = vi.spyOn(api, 'get').mockImplementation(
      () =>
        new Promise((resolve) => {
          gates.push(() => resolve({ data: png() }))
        })
    )
    const ids = Array.from(
      { length: IMAGE_BLOB_CONCURRENCY + 4 },
      (_, i) => `img_${String(i).padStart(20, '0')}`
    )
    renderWithQuery(
      <>
        {ids.map((id) => (
          <div key={id} className='relative'>
            {image(`/api/images/${id}/thumb`)}
          </div>
        ))}
      </>
    )

    await waitFor(() =>
      expect(get).toHaveBeenCalledTimes(IMAGE_BLOB_CONCURRENCY)
    )
    // The rest waits for a free slot.
    expect(get).toHaveBeenCalledTimes(IMAGE_BLOB_CONCURRENCY)

    // Finishing requests lets the waiting ones start, still never above the cap.
    gates.splice(0).forEach((open) => open())
    await waitFor(() => expect(get).toHaveBeenCalledTimes(ids.length))
    gates.splice(0).forEach((open) => open())
    await waitFor(() =>
      expect(document.querySelectorAll('img')).toHaveLength(ids.length)
    )
  })
})
