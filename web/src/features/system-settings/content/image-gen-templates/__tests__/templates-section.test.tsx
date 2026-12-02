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
import { render, screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { useState } from 'react'
import { toast } from 'sonner'
import { afterEach, beforeEach, expect, test, vi } from 'vitest'

import { api } from '@/lib/api'

import { SettingsPageProvider } from '../../../components/settings-page-context'
import { ImageGenTemplatesSection } from '../image-gen-templates-section'
import type { ImageGenTemplate } from '../types'

function makeTemplate(overrides: Partial<ImageGenTemplate>): ImageGenTemplate {
  return {
    id: 1,
    title: 'Lighthouse dusk',
    description: '',
    prompt: 'A lighthouse at dusk',
    image_url: '/image-samples/01.webp',
    image_urls: '[]',
    tags: '["sea"]',
    sort: 0,
    visible: true,
    created_at: 1,
    updated_at: 1,
    thumb_url: '',
    width: 1024,
    height: 1536,
    model: 'gpt-image-1',
    ...overrides,
  }
}

const ITEMS = [
  makeTemplate({ id: 1 }),
  makeTemplate({
    id: 2,
    title: 'Hidden one',
    visible: false,
    width: null,
    height: null,
    model: '',
  }),
]

function Fixture() {
  const [container, setContainer] = useState<HTMLDivElement | null>(null)
  return (
    <>
      <div ref={setContainer} />
      <SettingsPageProvider actionsContainer={container}>
        <ImageGenTemplatesSection />
      </SettingsPageProvider>
    </>
  )
}

function renderSection() {
  const client = new QueryClient({
    defaultOptions: { queries: { retry: false }, mutations: { retry: false } },
  })
  render(
    <QueryClientProvider client={client}>
      <Fixture />
    </QueryClientProvider>
  )
}

function listParams() {
  return vi
    .mocked(api.get)
    .mock.calls.filter(
      (call) => call[0] === '/api/admin/image-generation/templates'
    )
    .map((call) => (call[1] as { params: Record<string, unknown> }).params)
}

beforeEach(() => {
  vi.spyOn(api, 'get').mockImplementation(async (url: string) => {
    if (url === '/api/admin/image-generation/templates') {
      return {
        data: { success: true, data: { items: ITEMS, total: 2, page: 1 } },
      }
    }
    if (url === '/api/admin/image-generation/templates-export') {
      return { data: { success: true, data: { items: ITEMS } } }
    }
    throw new Error(`unexpected GET ${url}`)
  })
  vi.spyOn(api, 'post').mockResolvedValue({
    data: { success: true, data: { imported: 1, failed: 0, total: 1 } },
  })
  vi.spyOn(api, 'delete').mockResolvedValue({ data: { success: true } })
})

afterEach(() => vi.restoreAllMocks())

test('lists the templates with model, size, tags and visibility', async () => {
  renderSection()

  const rows = await screen.findAllByRole('row')
  const first = within(rows[1])
  expect(first.getByText('Lighthouse dusk')).toBeInTheDocument()
  expect(first.getByText('gpt-image-1 · 1024×1536')).toBeInTheDocument()
  expect(first.getByText('sea')).toBeInTheDocument()
  expect(first.getByText('Visible')).toBeInTheDocument()
  const second = within(rows[2])
  expect(second.getByText('Hidden one')).toBeInTheDocument()
  expect(second.getByText('Hidden')).toBeInTheDocument()
})

test('an unsafe cover address is never requested by the table', async () => {
  vi.mocked(api.get).mockImplementation(async () => ({
    data: {
      success: true,
      data: {
        items: [
          makeTemplate({
            id: 3,
            image_url: 'http://evil.example.com/a.webp',
            thumb_url: '',
          }),
        ],
        total: 1,
        page: 1,
      },
    },
  }))
  renderSection()

  await screen.findByText('Lighthouse dusk')
  expect(document.querySelector('img[src^="http://"]')).toBeNull()
  expect(screen.getByText('Image unavailable')).toBeInTheDocument()
})

test('searching sends the keyword and goes back to the first page', async () => {
  const user = userEvent.setup()
  renderSection()
  await screen.findByText('Lighthouse dusk')

  await user.type(
    screen.getByRole('textbox', { name: 'Search templates...' }),
    'dusk{Enter}'
  )

  await waitFor(() =>
    expect(listParams()).toContainEqual({
      keyword: 'dusk',
      page: 1,
      page_size: 20,
    })
  )
})

test('shows the empty state when there are no templates', async () => {
  vi.mocked(api.get).mockImplementation(async () => ({
    data: { success: true, data: { items: [], total: 0, page: 1 } },
  }))
  renderSection()

  expect(await screen.findByText('No templates found.')).toBeInTheDocument()
})

test('deleting asks for confirmation and then deletes by id', async () => {
  const user = userEvent.setup()
  renderSection()
  const rows = await screen.findAllByRole('row')

  await user.click(within(rows[1]).getByRole('button', { name: 'Open menu' }))
  await user.click(await screen.findByRole('menuitem', { name: /Delete/ }))
  expect(
    await screen.findByText(
      'Are you sure you want to delete "Lighthouse dusk"?'
    )
  ).toBeInTheDocument()
  expect(api.delete).not.toHaveBeenCalled()

  await user.click(screen.getByRole('button', { name: 'Delete' }))

  await waitFor(() =>
    expect(api.delete).toHaveBeenCalledWith(
      '/api/admin/image-generation/templates/1'
    )
  )
})

test('Add Template opens an empty form and Edit opens the saved one', async () => {
  const user = userEvent.setup()
  renderSection()
  const rows = await screen.findAllByRole('row')

  await user.click(within(rows[1]).getByRole('button', { name: 'Edit' }))
  expect(await screen.findByRole('textbox', { name: 'Title' })).toHaveValue(
    'Lighthouse dusk'
  )
  await user.click(screen.getByRole('button', { name: 'Cancel' }))
  await waitFor(() =>
    expect(screen.queryByRole('textbox', { name: 'Title' })).toBeNull()
  )

  await user.click(screen.getByRole('button', { name: 'Add Template' }))
  expect(await screen.findByRole('textbox', { name: 'Title' })).toHaveValue('')
})

test('importing skips rows with unsafe image addresses and sends the rest', async () => {
  const warn = vi.spyOn(toast, 'warning').mockReturnValue('')
  const user = userEvent.setup()
  renderSection()
  await screen.findByText('Lighthouse dusk')
  const file = new File(
    [
      JSON.stringify([
        {
          title: 'Good',
          prompt: 'P',
          image_url: '/image-samples/a.webp',
          width: 512,
          height: 512,
          model: 'm',
        },
        {
          title: 'Bad',
          prompt: 'P',
          image_url: 'http://evil.example.com/a.webp',
        },
      ]),
    ],
    'templates.json',
    { type: 'application/json' }
  )

  await user.upload(
    screen.getByLabelText('Import', { selector: 'input' }),
    file
  )

  await waitFor(() => expect(api.post).toHaveBeenCalledTimes(1))
  const [url, body] = vi.mocked(api.post).mock.calls[0] as [
    string,
    { items: { title: string; width: number | null }[] },
  ]
  expect(url).toBe('/api/admin/image-generation/templates-import')
  expect(body.items.map((item) => item.title)).toEqual(['Good'])
  expect(body.items[0].width).toBe(512)
  expect(warn).toHaveBeenCalledTimes(1)
})

test('importing a file with no usable row sends nothing', async () => {
  const warn = vi.spyOn(toast, 'warning').mockReturnValue('')
  const user = userEvent.setup()
  renderSection()
  await screen.findByText('Lighthouse dusk')
  const file = new File(
    [
      JSON.stringify([
        { title: 'Bad', prompt: 'P', image_url: 'javascript:alert(1)' },
      ]),
    ],
    'templates.json'
  )

  await user.upload(
    screen.getByLabelText('Import', { selector: 'input' }),
    file
  )

  await waitFor(() => expect(warn).toHaveBeenCalledTimes(1))
  expect(api.post).not.toHaveBeenCalled()
})

test('an unreadable import file is reported and nothing is sent', async () => {
  const error = vi.spyOn(toast, 'error').mockReturnValue('')
  const user = userEvent.setup()
  renderSection()
  await screen.findByText('Lighthouse dusk')

  await user.upload(
    screen.getByLabelText('Import', { selector: 'input' }),
    new File(['not json'], 'templates.json')
  )

  await waitFor(() => expect(error).toHaveBeenCalledWith('Invalid import file'))
  expect(api.post).not.toHaveBeenCalled()
})
