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
import { fireEvent, render, screen, waitFor } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { afterEach, beforeEach, expect, test, vi } from 'vitest'

import { api } from '@/lib/api'

import { ImageGenTemplateFormDialog } from '../components/image-gen-template-form-dialog'
import type { ImageGenTemplate } from '../types'

const TEMPLATE: ImageGenTemplate = {
  id: 7,
  title: 'Lighthouse dusk',
  description: 'Calm sea',
  prompt: 'A lighthouse at dusk',
  image_url: '/image-samples/01-lighthouse-dusk.webp',
  image_urls: '["/image-samples/01-lighthouse-dusk.webp"]',
  tags: '["sea","dusk"]',
  sort: 3,
  visible: false,
  created_at: 1,
  updated_at: 2,
  thumb_url: '/image-samples/01-lighthouse-dusk-thumb.webp',
  width: 1024,
  height: 1536,
  model: 'gpt-image-1',
}

function renderDialog(template: ImageGenTemplate | null = null) {
  const onOpenChange = vi.fn()
  const client = new QueryClient({
    defaultOptions: { queries: { retry: false }, mutations: { retry: false } },
  })
  render(
    <QueryClientProvider client={client}>
      <ImageGenTemplateFormDialog
        open
        onOpenChange={onOpenChange}
        template={template}
      />
    </QueryClientProvider>
  )
  return { onOpenChange }
}

beforeEach(() => {
  vi.spyOn(api, 'post').mockResolvedValue({ data: { success: true, data: {} } })
  vi.spyOn(api, 'put').mockResolvedValue({ data: { success: true, data: {} } })
})

afterEach(() => vi.restoreAllMocks())

const submit = (name: string) => screen.getByRole('button', { name })

async function fillRequired(user: ReturnType<typeof userEvent.setup>) {
  await user.type(screen.getByRole('textbox', { name: 'Title' }), 'Lighthouse')
  await user.type(
    screen.getByRole('textbox', { name: 'Prompt' }),
    'A lighthouse'
  )
  await user.type(
    screen.getByRole('textbox', { name: 'Cover Image URL' }),
    '/image-samples/lighthouse.webp'
  )
}

test('an empty form shows the required-field errors and sends nothing', async () => {
  const user = userEvent.setup()
  renderDialog()

  await user.click(submit('Create Template'))

  expect(await screen.findByText('Title is required')).toBeInTheDocument()
  expect(screen.getByText('Prompt is required')).toBeInTheDocument()
  expect(
    screen.getAllByText('Enter a same-site path or an https address')
  ).toHaveLength(1)
  expect(api.post).not.toHaveBeenCalled()
})

test.each([
  ['http://images.example.com/a.webp'],
  ['javascript:alert(1)'],
  ['//evil.example.com/a.webp'],
  ['data:image/png;base64,AAAA'],
])('the cover address %s is rejected and shows no preview', async (address) => {
  const user = userEvent.setup()
  renderDialog()
  await fillRequired(user)
  const cover = screen.getByRole('textbox', { name: 'Cover Image URL' })

  await user.clear(cover)
  await user.type(cover, address)
  await user.click(submit('Create Template'))

  await waitFor(() => expect(cover).toHaveAttribute('aria-invalid', 'true'))
  expect(api.post).not.toHaveBeenCalled()
  expect(document.querySelector(`img[src="${address}"]`)).toBeNull()
})

test('an invalid thumbnail address is rejected, an empty one is fine', async () => {
  const user = userEvent.setup()
  renderDialog()
  await fillRequired(user)
  const thumb = screen.getByRole('textbox', { name: 'Thumbnail URL' })

  await user.type(thumb, 'http://insecure.example.com/t.webp')
  await user.click(submit('Create Template'))
  await waitFor(() => expect(thumb).toHaveAttribute('aria-invalid', 'true'))
  expect(api.post).not.toHaveBeenCalled()

  await user.clear(thumb)
  await user.click(submit('Create Template'))
  await waitFor(() => expect(api.post).toHaveBeenCalledTimes(1))
})

test.each([['0'], ['16385'], ['12.5'], ['abc']])(
  'width and height %s are rejected',
  async (value) => {
    const user = userEvent.setup()
    renderDialog()
    await fillRequired(user)
    const width = screen.getByRole('textbox', { name: 'Width (px)' })
    const height = screen.getByRole('textbox', { name: 'Height (px)' })

    await user.type(width, value)
    await user.type(height, value)
    await user.click(submit('Create Template'))

    await waitFor(() => expect(width).toHaveAttribute('aria-invalid', 'true'))
    expect(height).toHaveAttribute('aria-invalid', 'true')
    expect(api.post).not.toHaveBeenCalled()
  }
)

test('too many or unsafe preview addresses are rejected', async () => {
  const user = userEvent.setup()
  renderDialog()
  await fillRequired(user)
  const previews = screen.getByRole('textbox', { name: 'Preview Image URLs' })

  fireEvent.change(previews, { target: { value: '/1\n/2\n/3\n/4\n/5' } })
  await user.click(submit('Create Template'))
  expect(
    await screen.findByText('Use at most 4 preview images')
  ).toBeInTheDocument()

  fireEvent.change(previews, {
    target: { value: '/1\nhttp://x.example.com/2' },
  })
  await user.click(submit('Create Template'))
  await waitFor(() => expect(previews).toHaveAttribute('aria-invalid', 'true'))
  expect(api.post).not.toHaveBeenCalled()
})

test('a valid form creates the template with the media fields and closes', async () => {
  const user = userEvent.setup()
  const { onOpenChange } = renderDialog()
  await fillRequired(user)
  await user.type(
    screen.getByRole('textbox', { name: 'Thumbnail URL' }),
    'https://cdn.example.com/t.webp'
  )
  await user.type(screen.getByRole('textbox', { name: 'Width (px)' }), '1024')
  await user.type(screen.getByRole('textbox', { name: 'Height (px)' }), '1536')
  await user.type(screen.getByRole('textbox', { name: 'Model' }), 'gpt-image-1')
  await user.type(screen.getByRole('textbox', { name: 'Tags' }), 'sea, dusk')
  fireEvent.change(
    screen.getByRole('textbox', { name: 'Preview Image URLs' }),
    {
      target: { value: '/a.webp\n/a.webp\n/b.webp' },
    }
  )
  await user.click(submit('Create Template'))

  await waitFor(() => expect(api.post).toHaveBeenCalledTimes(1))
  expect(api.post).toHaveBeenCalledWith(
    '/api/admin/image-generation/templates',
    {
      title: 'Lighthouse',
      description: '',
      prompt: 'A lighthouse',
      image_url: '/image-samples/lighthouse.webp',
      thumb_url: 'https://cdn.example.com/t.webp',
      width: 1024,
      height: 1536,
      model: 'gpt-image-1',
      image_urls: '["/a.webp","/b.webp"]',
      tags: '["sea","dusk"]',
      sort: 0,
      visible: true,
    }
  )
  await waitFor(() => expect(onOpenChange).toHaveBeenCalledWith(false))
})

test('empty width and height are sent as null', async () => {
  const user = userEvent.setup()
  renderDialog()
  await fillRequired(user)

  await user.click(submit('Create Template'))

  await waitFor(() => expect(api.post).toHaveBeenCalledTimes(1))
  const payload = vi.mocked(api.post).mock.calls[0][1] as Record<
    string,
    unknown
  >
  expect(payload.width).toBeNull()
  expect(payload.height).toBeNull()
  expect(payload.thumb_url).toBe('')
  expect(payload.model).toBe('')
})

test('editing fills in the saved values and updates by id', async () => {
  const user = userEvent.setup()
  const { onOpenChange } = renderDialog(TEMPLATE)

  expect(await screen.findByRole('textbox', { name: 'Title' })).toHaveValue(
    'Lighthouse dusk'
  )
  expect(screen.getByRole('textbox', { name: 'Width (px)' })).toHaveValue(
    '1024'
  )
  expect(screen.getByRole('textbox', { name: 'Height (px)' })).toHaveValue(
    '1536'
  )
  expect(screen.getByRole('textbox', { name: 'Model' })).toHaveValue(
    'gpt-image-1'
  )
  expect(screen.getByRole('textbox', { name: 'Thumbnail URL' })).toHaveValue(
    '/image-samples/01-lighthouse-dusk-thumb.webp'
  )
  expect(screen.getByRole('switch', { name: 'Visible' })).not.toBeChecked()

  await user.clear(screen.getByRole('textbox', { name: 'Title' }))
  await user.type(screen.getByRole('textbox', { name: 'Title' }), 'Renamed')
  await user.click(submit('Update Template'))

  await waitFor(() => expect(api.put).toHaveBeenCalledTimes(1))
  expect(api.put).toHaveBeenCalledWith(
    '/api/admin/image-generation/templates/7',
    expect.objectContaining({
      title: 'Renamed',
      width: 1024,
      height: 1536,
      model: 'gpt-image-1',
      visible: false,
      tags: '["sea","dusk"]',
    })
  )
  await waitFor(() => expect(onOpenChange).toHaveBeenCalledWith(false))
})

test('a template saved before the media fields existed opens with them empty', async () => {
  const legacy = { ...TEMPLATE } as Partial<ImageGenTemplate>
  delete legacy.width
  delete legacy.height
  delete legacy.thumb_url
  delete legacy.model
  renderDialog(legacy as ImageGenTemplate)

  expect(await screen.findByRole('textbox', { name: 'Title' })).toHaveValue(
    'Lighthouse dusk'
  )
  expect(screen.getByRole('textbox', { name: 'Width (px)' })).toHaveValue('')
  expect(screen.getByRole('textbox', { name: 'Thumbnail URL' })).toHaveValue('')
  expect(screen.getByRole('textbox', { name: 'Model' })).toHaveValue('')
})

test('a failed save keeps the dialog open', async () => {
  const user = userEvent.setup()
  vi.mocked(api.post).mockResolvedValue({
    data: { success: false, message: 'duplicate title' },
  })
  const { onOpenChange } = renderDialog()
  await fillRequired(user)

  await user.click(submit('Create Template'))

  await waitFor(() => expect(api.post).toHaveBeenCalledTimes(1))
  await waitFor(() => expect(submit('Create Template')).toBeEnabled())
  expect(onOpenChange).not.toHaveBeenCalled()
})
