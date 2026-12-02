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
import {
  fireEvent,
  render,
  screen,
  waitFor,
  within,
} from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { useState } from 'react'
import { afterEach, beforeEach, expect, test, vi } from 'vitest'

import { api } from '@/lib/api'

import { SettingsPageProvider } from '../../../components/settings-page-context'
import type { ContentSettings } from '../../../types'
import { ImageStudioSection } from '../image-studio-section'

const BASE = {
  'image_studio_setting.models': JSON.stringify([
    {
      model: 'gpt-image-1',
      sizes: ['1024x1024'],
      qualities: ['auto'],
      max_n: 2,
      supports_edit: true,
    },
  ]),
  'image_studio_setting.max_prompt_chars': 32000,
  'image_studio_setting.max_upload_bytes': 10 * 1024 * 1024,
  'image_studio_setting.max_images_per_user': 5000,
  'image_studio_setting.max_running_jobs_per_user': 2,
  'image_studio_setting.jobs_per_minute_per_user': 6,
  'image_studio_setting.job_timeout_seconds': 300,
  'image_studio_setting.showcase_hosts': '["images.example.com"]',
  'image_studio_setting.storage_driver': 'local',
  'image_studio_setting.local_dir': 'image-studio',
  'image_studio_setting.s3_endpoint': 'https://s3.example.com',
  'image_studio_setting.s3_region': 'us-east-1',
  'image_studio_setting.s3_bucket': 'my-images',
  'image_studio_setting.s3_prefix': '',
  'image_studio_setting.s3_access_key_id': 'AKIA0000',
  'image_studio_setting.s3_force_path_style': false,
} as unknown as ContentSettings

function Fixture(props: { settings: ContentSettings }) {
  const [container, setContainer] = useState<HTMLDivElement | null>(null)
  return (
    <>
      <div ref={setContainer} />
      <SettingsPageProvider actionsContainer={container}>
        <ImageStudioSection settings={props.settings} />
      </SettingsPageProvider>
    </>
  )
}

function renderSection(overrides: Record<string, unknown> = {}) {
  const client = new QueryClient({
    defaultOptions: { queries: { retry: false }, mutations: { retry: false } },
  })
  render(
    <QueryClientProvider client={client}>
      <Fixture settings={{ ...BASE, ...overrides } as ContentSettings} />
    </QueryClientProvider>
  )
}

let secretConfigured = true
let unpricedModels: string[] = []

beforeEach(() => {
  secretConfigured = true
  unpricedModels = []
  vi.spyOn(api, 'get').mockImplementation(async (url: string) => {
    if (url === '/api/admin/images/storage') {
      return {
        data: {
          success: true,
          data: {
            storage_driver: 'local',
            s3_secret_configured: secretConfigured,
          },
        },
      }
    }
    if (url === '/api/admin/images/unpriced-models') {
      return { data: { success: true, data: { models: unpricedModels } } }
    }
    if (url === '/api/group/') {
      return {
        data: { success: true, data: ['vip', 'default', 'images-pool'] },
      }
    }
    if (url === '/api/channel/models_enabled') {
      return { data: { success: true, data: ['gpt-image-1', 'other-model'] } }
    }
    throw new Error(`unexpected GET ${url}`)
  })
  vi.spyOn(api, 'put').mockResolvedValue({
    data: { success: true, message: '' },
  })
  vi.spyOn(api, 'post').mockResolvedValue({
    data: { success: true, data: { ok: true } },
  })
})

afterEach(() => vi.restoreAllMocks())

const saveButton = () =>
  screen.getByRole('button', { name: 'Save image studio settings' })

function putBodies() {
  return vi
    .mocked(api.put)
    .mock.calls.map((call) => call[1] as { key: string; value: unknown })
}

test('shows the saved models, limits and hosts, and only the local fields for the local driver', async () => {
  renderSection()

  expect(
    await screen.findByRole('group', { name: 'gpt-image-1' })
  ).toBeInTheDocument()
  expect(
    screen.getByRole('spinbutton', { name: 'Maximum prompt length' })
  ).toHaveValue(32000)
  expect(
    screen.getByRole('spinbutton', { name: 'Maximum upload size (MB)' })
  ).toHaveValue(10)
  expect(screen.getByText('images.example.com')).toBeInTheDocument()
  expect(screen.getByRole('textbox', { name: 'Local directory' })).toHaveValue(
    'image-studio'
  )
  expect(screen.queryByLabelText('Secret access key')).toBeNull()
})

test('warns on a listed model that has no price and stays quiet when it is priced', async () => {
  unpricedModels = ['gpt-image-1']
  renderSection()

  const row = await screen.findByRole('group', { name: 'gpt-image-1' })
  expect(
    await within(row).findByText(/This model has no price set/)
  ).toBeInTheDocument()
})

test('shows no price warning when every listed model is priced', async () => {
  renderSection()

  const row = await screen.findByRole('group', { name: 'gpt-image-1' })
  await waitFor(() =>
    expect(api.get).toHaveBeenCalledWith('/api/admin/images/unpriced-models')
  )
  expect(within(row).queryByText(/This model has no price set/)).toBeNull()
})

test('lists the system groups with a "not set" choice and warns while no group is bound', async () => {
  renderSection()

  const select = await screen.findByRole('combobox', {
    name: 'Group for Images',
  })
  await waitFor(() =>
    expect(
      within(select)
        .getAllByRole('option')
        .map((option) => option.textContent)
    ).toEqual([
      'Not set (image generation off)',
      'default',
      'images-pool',
      'vip',
    ])
  )
  expect(select).toHaveValue('')
  expect(
    screen.getByText(/No group is set, so nobody can generate or edit images/)
  ).toBeInTheDocument()
  expect(
    screen.getByText(/Every image request runs in this group/)
  ).toBeInTheDocument()
})

test('shows the bound group without the warning, even when the group no longer exists', async () => {
  renderSection({ 'image_studio_setting.group': 'old-pool' })

  const select = await screen.findByRole('combobox', {
    name: 'Group for Images',
  })
  expect(select).toHaveValue('old-pool')
  expect(
    screen.queryByText(/No group is set, so nobody can generate or edit images/)
  ).toBeNull()
})

test('choosing a group saves only that option and hides the warning', async () => {
  const user = userEvent.setup()
  renderSection()
  const select = await screen.findByRole('combobox', {
    name: 'Group for Images',
  })
  await within(select).findByRole('option', { name: 'images-pool' })

  await user.selectOptions(select, 'images-pool')
  await user.click(saveButton())

  await waitFor(() => expect(api.put).toHaveBeenCalledTimes(1))
  expect(putBodies()).toEqual([
    { key: 'image_studio_setting.group', value: 'images-pool' },
  ])
  await waitFor(() =>
    expect(
      screen.queryByText(
        /No group is set, so nobody can generate or edit images/
      )
    ).toBeNull()
  )
})

test('clearing the group saves an empty value, which turns generation off', async () => {
  const user = userEvent.setup()
  renderSection({ 'image_studio_setting.group': 'images-pool' })
  const select = await screen.findByRole('combobox', {
    name: 'Group for Images',
  })

  await user.selectOptions(select, '')
  await user.click(saveButton())

  await waitFor(() => expect(api.put).toHaveBeenCalledTimes(1))
  expect(putBodies()).toEqual([
    { key: 'image_studio_setting.group', value: '' },
  ])
})

test('a server rejection of the group is shown on the group field', async () => {
  vi.mocked(api.put).mockResolvedValue({
    data: {
      success: false,
      message: 'Invalid image studio setting: group',
      message_key: 'Invalid image studio setting: {{field}}',
      message_params: { field: 'group' },
    },
  })
  const user = userEvent.setup()
  renderSection()
  const select = await screen.findByRole('combobox', {
    name: 'Group for Images',
  })
  await within(select).findByRole('option', { name: 'vip' })

  await user.selectOptions(select, 'vip')
  await user.click(saveButton())

  expect(
    await screen.findByText('Invalid image studio setting: group')
  ).toBeInTheDocument()
})

test('saving with no edits sends no option request', async () => {
  const user = userEvent.setup()
  renderSection()
  await screen.findByRole('group', { name: 'gpt-image-1' })

  await user.click(saveButton())

  await waitFor(() => expect(saveButton()).toBeEnabled())
  expect(api.put).not.toHaveBeenCalled()
})

test('saving sends only the changed options with typed values', async () => {
  const user = userEvent.setup()
  renderSection()
  const prompt = await screen.findByRole('spinbutton', {
    name: 'Maximum prompt length',
  })

  fireEvent.change(prompt, { target: { value: '1000' } })
  fireEvent.change(
    screen.getByRole('spinbutton', { name: 'Maximum upload size (MB)' }),
    {
      target: { value: '2.5' },
    }
  )
  await user.click(saveButton())

  await waitFor(() => expect(api.put).toHaveBeenCalledTimes(2))
  expect(putBodies()).toEqual([
    { key: 'image_studio_setting.max_prompt_chars', value: 1000 },
    { key: 'image_studio_setting.max_upload_bytes', value: 2.5 * 1024 * 1024 },
  ])
})

test.each([
  ['Maximum prompt length', '0'],
  ['Maximum prompt length', '100001'],
  ['Maximum upload size (MB)', '65'],
  ['Running jobs per user', '21'],
  ['Jobs per minute per user', '0'],
  ['Job timeout (seconds)', '29'],
  ['Images per user', '0'],
])('%s = %s is rejected inline and nothing is saved', async (label, value) => {
  const user = userEvent.setup()
  renderSection()
  const input = await screen.findByRole('spinbutton', { name: label })

  fireEvent.change(input, { target: { value } })
  await user.click(saveButton())

  await waitFor(() => expect(input).toHaveAttribute('aria-invalid', 'true'))
  expect(api.put).not.toHaveBeenCalled()
})

test('a host name with a scheme is rejected inline and nothing is saved', async () => {
  const user = userEvent.setup()
  renderSection()
  const hosts = await screen.findByRole('textbox', {
    name: 'Allowed image hosts',
  })

  await user.type(hosts, 'https://evil.example.com{Enter}')
  await user.click(saveButton())

  expect(
    await screen.findByText(
      /Use lower-case host names such as images\.example\.com/
    )
  ).toBeInTheDocument()
  expect(api.put).not.toHaveBeenCalled()
})

test('typed host names are saved lower-cased as a JSON list', async () => {
  const user = userEvent.setup()
  renderSection()
  const hosts = await screen.findByRole('textbox', {
    name: 'Allowed image hosts',
  })

  await user.type(hosts, 'CDN.Example.com{Enter}')
  await user.click(saveButton())

  await waitFor(() => expect(api.put).toHaveBeenCalledTimes(1))
  expect(putBodies()[0]).toEqual({
    key: 'image_studio_setting.showcase_hosts',
    value: '["images.example.com","cdn.example.com"]',
  })
})

test('a model can be added, validated and saved with the models list', async () => {
  const user = userEvent.setup()
  renderSection()
  await screen.findByRole('group', { name: 'gpt-image-1' })

  await user.click(screen.getByRole('button', { name: 'Add model' }))
  await user.click(saveButton())
  // The new row has no name yet.
  expect(
    await screen.findByText(/Enter a model name of up to 128 characters/)
  ).toBeInTheDocument()
  expect(api.put).not.toHaveBeenCalled()

  const names = screen.getAllByRole('combobox', { name: 'Model name' })
  await user.type(names[1], 'other-model')
  await user.click(saveButton())

  await waitFor(() => expect(api.put).toHaveBeenCalledTimes(1))
  const body = putBodies()[0]
  expect(body.key).toBe('image_studio_setting.models')
  expect(JSON.parse(String(body.value))).toEqual([
    {
      model: 'gpt-image-1',
      sizes: ['1024x1024'],
      qualities: ['auto'],
      max_n: 2,
      supports_edit: true,
    },
    {
      model: 'other-model',
      sizes: ['1024x1024'],
      qualities: ['auto'],
      max_n: 1,
      supports_edit: false,
    },
  ])
})

test('removing a model saves the shorter list', async () => {
  const user = userEvent.setup()
  renderSection()
  await screen.findByRole('group', { name: 'gpt-image-1' })

  await user.click(
    screen.getByRole('button', { name: 'Remove model gpt-image-1' })
  )
  expect(screen.getByText(/No image models yet/)).toBeInTheDocument()
  await user.click(saveButton())

  await waitFor(() => expect(api.put).toHaveBeenCalledTimes(1))
  expect(putBodies()[0]).toEqual({
    key: 'image_studio_setting.models',
    value: '[]',
  })
})

test('the S3 secret is write-only: shown as configured, never filled in, and kept when left empty', async () => {
  const user = userEvent.setup()
  renderSection()
  await screen.findByRole('group', { name: 'gpt-image-1' })

  await user.click(screen.getByRole('radio', { name: 'S3-compatible storage' }))
  const secret = await screen.findByLabelText('Secret access key')
  expect(secret).toHaveValue('')
  expect(await screen.findByText('Configured')).toBeInTheDocument()
  expect(secret).toHaveAttribute(
    'placeholder',
    'Leave empty to keep the current secret'
  )
  expect(secret).toHaveAttribute('type', 'password')

  await user.click(saveButton())

  await waitFor(() => expect(api.put).toHaveBeenCalledTimes(1))
  expect(putBodies()).toEqual([
    { key: 'image_studio_setting.storage_driver', value: 's3' },
  ])
})

test('a new secret is sent once under the write-only key and the field is cleared after saving', async () => {
  const user = userEvent.setup()
  secretConfigured = false
  renderSection({ 'image_studio_setting.storage_driver': 's3' })
  const secret = await screen.findByLabelText('Secret access key')
  expect(await screen.findByText('Not set')).toBeInTheDocument()

  await user.type(secret, 'super-secret-value')
  expect(screen.queryByText('Not set')).toBeNull()
  await user.click(saveButton())

  await waitFor(() => expect(api.put).toHaveBeenCalledTimes(1))
  expect(putBodies()).toEqual([
    { key: 'image_studio_setting.s3_secret', value: 'super-secret-value' },
  ])
  await waitFor(() =>
    expect(screen.getByLabelText('Secret access key')).toHaveValue('')
  )
  expect(screen.queryByDisplayValue('super-secret-value')).toBeNull()
})

test('S3 field errors are shown inline without saving', async () => {
  const user = userEvent.setup()
  renderSection({ 'image_studio_setting.storage_driver': 's3' })
  const endpoint = await screen.findByRole('textbox', { name: 'Endpoint' })

  fireEvent.change(endpoint, {
    target: { value: 'https://s3.example.com/bucket' },
  })
  fireEvent.change(screen.getByRole('textbox', { name: 'Bucket' }), {
    target: { value: 'Bad_Bucket' },
  })
  await user.click(saveButton())

  await waitFor(() => expect(endpoint).toHaveAttribute('aria-invalid', 'true'))
  expect(screen.getByRole('textbox', { name: 'Bucket' })).toHaveAttribute(
    'aria-invalid',
    'true'
  )
  expect(api.put).not.toHaveBeenCalled()
})

test('a server rejection is mapped to the field it names', async () => {
  const user = userEvent.setup()
  vi.mocked(api.put).mockResolvedValue({
    data: {
      success: false,
      message: 'Invalid image studio setting: showcase_hosts',
      message_key: 'Invalid image studio setting: {{field}}',
      message_params: { field: 'showcase_hosts' },
    },
  })
  renderSection()
  const prompt = await screen.findByRole('spinbutton', {
    name: 'Maximum prompt length',
  })
  fireEvent.change(prompt, { target: { value: '500' } })
  await user.click(saveButton())

  const hosts = screen.getByRole('textbox', { name: 'Allowed image hosts' })
  await waitFor(() => expect(hosts).toHaveAttribute('aria-invalid', 'true'))
  expect(
    await screen.findByText('Invalid image studio setting: showcase_hosts')
  ).toBeInTheDocument()
})

test('Test storage is disabled while there are unsaved changes and shows a passing result', async () => {
  const user = userEvent.setup()
  renderSection()
  const test_ = await screen.findByRole('button', { name: 'Test storage' })
  expect(test_).toBeEnabled()

  fireEvent.change(
    screen.getByRole('spinbutton', { name: 'Maximum prompt length' }),
    {
      target: { value: '500' },
    }
  )
  await waitFor(() =>
    expect(screen.getByRole('button', { name: 'Test storage' })).toBeDisabled()
  )
  expect(screen.getByText(/Save your changes first/)).toBeInTheDocument()

  fireEvent.change(
    screen.getByRole('spinbutton', { name: 'Maximum prompt length' }),
    {
      target: { value: '32000' },
    }
  )
  await waitFor(() =>
    expect(screen.getByRole('button', { name: 'Test storage' })).toBeEnabled()
  )
  await user.click(screen.getByRole('button', { name: 'Test storage' }))

  expect(await screen.findByText('Storage test passed')).toBeInTheDocument()
  expect(api.post).toHaveBeenCalledWith(
    '/api/admin/images/storage/test',
    null,
    expect.anything()
  )
})

test('a failed storage test shows the reason code and nothing else from the server', async () => {
  const user = userEvent.setup()
  vi.mocked(api.post).mockResolvedValue({
    data: {
      success: false,
      message: 'Image storage test failed',
      code: 'IMAGE_STORAGE_TEST_FAILED',
      reason: 'access_denied',
    },
  })
  renderSection()

  await user.click(await screen.findByRole('button', { name: 'Test storage' }))

  const status = await screen.findByRole('status')
  await waitFor(() =>
    expect(within(status).getByText('access_denied')).toBeInTheDocument()
  )
  expect(within(status).getByText(/Access was denied/)).toBeInTheDocument()
  expect(within(status).queryByText('Storage test passed')).toBeNull()
})
