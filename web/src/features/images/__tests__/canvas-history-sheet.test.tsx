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
import { afterEach, describe, expect, it, vi } from 'vitest'

import { api } from '@/lib/api'

import { CanvasHistorySheet } from '../components/canvas/history/history-sheet'
import {
  canvasId,
  installCanvasServer,
  newServer,
  type FakeServer,
} from './canvas-server'

const toast = vi.hoisted(() => ({
  error: vi.fn(),
  success: vi.fn(),
  plain: vi.fn(),
}))
vi.mock('sonner', () => ({
  toast: Object.assign((...args: unknown[]) => toast.plain(...args), toast),
}))

function renderSheet(
  server: FakeServer,
  props: Partial<React.ComponentProps<typeof CanvasHistorySheet>> = {}
) {
  installCanvasServer(server)
  const onOpenChange = vi.fn()
  const onOpenCanvas = vi.fn()
  const onNewCanvas = vi.fn()
  const client = new QueryClient({
    defaultOptions: { queries: { retry: false } },
  })
  const view = render(
    <QueryClientProvider client={client}>
      <CanvasHistorySheet
        open
        onOpenChange={onOpenChange}
        activeId={canvasId(server.activeN)}
        hosts={[]}
        busy={false}
        focusTick={0}
        onOpenCanvas={onOpenCanvas}
        onNewCanvas={onNewCanvas}
        {...props}
      />
    </QueryClientProvider>
  )
  return { ...view, onOpenChange, onOpenCanvas, onNewCanvas }
}

const rowOf = (name: RegExp | string) =>
  screen.getByRole('button', { name: new RegExp(`^Open canvas ${name}`) })

afterEach(() => {
  vi.restoreAllMocks()
  for (const fn of Object.values(toast)) fn.mockClear()
})

describe('history panel: list', () => {
  it('lists every canvas, marks the current one and shows the total', async () => {
    renderSheet(
      newServer([
        { n: 1, name: 'Spring set', members: [1, 2] },
        { n: 2, name: null, members: [3] },
      ])
    )

    const current = await screen.findByRole('button', {
      name: 'Open canvas Spring set, 2 images',
    })
    expect(current).toHaveAttribute('aria-current', 'true')
    expect(
      screen.getByRole('button', {
        name: 'Open canvas Untitled canvas, 1 images',
      })
    ).not.toHaveAttribute('aria-current')
    expect(screen.getByText('Current')).toBeInTheDocument()
    expect(screen.getByText('2 of 200 canvases')).toBeInTheDocument()
  })

  it('opens a canvas from its row', async () => {
    const user = userEvent.setup()
    const { onOpenCanvas } = renderSheet(
      newServer([
        { n: 1, name: 'A' },
        { n: 2, name: 'Beach' },
      ])
    )

    await user.click(
      await screen.findByRole('button', { name: /^Open canvas Beach/ })
    )
    expect(onOpenCanvas).toHaveBeenCalledWith(canvasId(2))
  })

  it('says so when this is the only canvas', async () => {
    renderSheet(newServer([{ n: 1, name: 'Only', members: [1] }]))
    expect(
      await screen.findByText(/This is your only canvas/)
    ).toBeInTheDocument()
  })

  it('loads the next page on request and keeps the first page', async () => {
    const user = userEvent.setup()
    const canvases = Array.from({ length: 25 }, (_, i) => ({
      n: i + 1,
      name: `Canvas ${String(i + 1).padStart(2, '0')}`,
      updatedAt: 1_780_000_000 - i,
    }))
    renderSheet(newServer(canvases))

    await screen.findByRole('button', { name: /^Open canvas Canvas 01/ })
    expect(screen.queryByRole('button', { name: /Canvas 21/ })).toBeNull()
    await user.click(screen.getByRole('button', { name: 'Load more' }))

    expect(
      await screen.findByRole('button', { name: /^Open canvas Canvas 25/ })
    ).toBeInTheDocument()
    expect(rowOf('Canvas 01')).toBeInTheDocument()
    expect(screen.queryByRole('button', { name: 'Load more' })).toBeNull()
  })

  it('shows an error state with a retry when the list cannot be loaded', async () => {
    const user = userEvent.setup()
    const server = newServer([{ n: 1, name: 'Spring set' }])
    server.failNext = {
      op: 'list',
      status: 500,
      data: { code: 'IMAGE_INTERNAL' },
    }
    renderSheet(server)

    expect(
      await screen.findByText("Couldn't load your canvases.")
    ).toBeInTheDocument()
    await user.click(screen.getByRole('button', { name: /Retry|Try again/ }))
    expect(
      await screen.findByRole('button', { name: /^Open canvas Spring set/ })
    ).toBeInTheDocument()
  })

  it('warns near the 200 canvas limit and blocks a new canvas at the limit', async () => {
    const server = newServer([
      { n: 1, name: 'A' },
      { n: 2, name: 'B' },
    ])
    server.totalOverride = 200
    renderSheet(server)

    expect(
      await screen.findByText(/reached the limit of 200 canvases/)
    ).toBeInTheDocument()
    expect(screen.getByRole('button', { name: 'New canvas' })).toBeDisabled()
  })

  it('starts a new canvas from the panel', async () => {
    const user = userEvent.setup()
    const { onNewCanvas } = renderSheet(
      newServer([{ n: 1, name: 'A', members: [1] }])
    )
    await user.click(await screen.findByRole('button', { name: 'New canvas' }))
    expect(onNewCanvas).toHaveBeenCalledTimes(1)
  })
})

describe('history panel: search', () => {
  it('searches by name only after the typing pauses, and says when nothing matches', async () => {
    const user = userEvent.setup()
    const server = newServer([
      { n: 1, name: 'Spring set' },
      { n: 2, name: 'Beach' },
    ])
    renderSheet(server)
    await screen.findByRole('button', { name: /^Open canvas Beach/ })
    const listCalls = () =>
      server.calls.filter((c) => c.url === '/api/images/canvases').length
    const before = listCalls()

    await user.type(
      screen.getByRole('searchbox', { name: 'Search canvases by name' }),
      'zzz'
    )
    // Typing does not send a request per key.
    expect(listCalls()).toBe(before)
    expect(await screen.findByText('No canvases found')).toBeInTheDocument()
    expect(listCalls()).toBe(before + 1)
    expect(api.get).toHaveBeenCalledWith(
      '/api/images/canvases',
      expect.objectContaining({
        params: expect.objectContaining({ q: 'zzz' }),
      })
    )
  })
})

describe('history panel: closing', () => {
  it('closes on Escape', async () => {
    const user = userEvent.setup()
    const { onOpenChange } = renderSheet(newServer([{ n: 1, name: 'A' }]))
    await screen.findByRole('button', { name: /^Open canvas A/ })
    await user.keyboard('{Escape}')
    expect(onOpenChange).toHaveBeenCalledWith(false, expect.anything())
  })

  it('names the dialog and keeps focus inside it', async () => {
    renderSheet(newServer([{ n: 1, name: 'A' }]))
    const dialog = await screen.findByRole('dialog', { name: 'Canvas history' })
    await waitFor(() =>
      expect(dialog.contains(document.activeElement)).toBe(true)
    )
  })

  it('closes with its own Close button', async () => {
    const user = userEvent.setup()
    const { onOpenChange } = renderSheet(newServer([{ n: 1, name: 'A' }]))
    await user.click(await screen.findByRole('button', { name: 'Close' }))
    expect(onOpenChange).toHaveBeenCalledWith(false)
  })
})

async function openMenu(
  user: ReturnType<typeof userEvent.setup>,
  name: string
) {
  await user.click(
    await screen.findByRole('button', { name: `Actions for ${name}` })
  )
}

describe('history panel: rename', () => {
  it('saves a new name with Enter against the canvas version', async () => {
    const user = userEvent.setup()
    const server = newServer([{ n: 1, name: 'Old', version: 3 }])
    renderSheet(server)

    await openMenu(user, 'Old')
    await user.click(await screen.findByRole('menuitem', { name: 'Rename' }))
    const input = screen.getByRole('textbox', { name: 'Canvas name' })
    await user.clear(input)
    await user.type(input, 'New name{Enter}')

    expect(
      await screen.findByRole('button', { name: /^Open canvas New name/ })
    ).toBeInTheDocument()
    expect(server.calls.find((c) => c.method === 'PATCH')?.body).toEqual({
      name: 'New name',
      version: 3,
    })
  })

  it('cancels with Escape without closing the panel or sending anything', async () => {
    const user = userEvent.setup()
    const server = newServer([{ n: 1, name: 'Old' }])
    const { onOpenChange } = renderSheet(server)

    await openMenu(user, 'Old')
    await user.click(await screen.findByRole('menuitem', { name: 'Rename' }))
    await user.type(
      screen.getByRole('textbox', { name: 'Canvas name' }),
      'x{Escape}'
    )

    expect(screen.queryByRole('textbox', { name: 'Canvas name' })).toBeNull()
    expect(rowOf('Old')).toBeInTheDocument()
    expect(onOpenChange).not.toHaveBeenCalled()
    expect(server.calls.some((c) => c.method === 'PATCH')).toBe(false)
  })

  it('turns an emptied name into untitled', async () => {
    const user = userEvent.setup()
    const server = newServer([{ n: 1, name: 'Old' }])
    renderSheet(server)

    await openMenu(user, 'Old')
    await user.click(await screen.findByRole('menuitem', { name: 'Rename' }))
    await user.clear(screen.getByRole('textbox', { name: 'Canvas name' }))
    await user.keyboard('{Enter}')

    await waitFor(() =>
      expect(server.calls.find((c) => c.method === 'PATCH')?.body).toEqual({
        name: null,
        version: 1,
      })
    )
  })

  it('rejects a 61-character name on the spot and sends nothing', async () => {
    const user = userEvent.setup()
    const server = newServer([{ n: 1, name: 'Old' }])
    renderSheet(server)

    await openMenu(user, 'Old')
    await user.click(await screen.findByRole('menuitem', { name: 'Rename' }))
    const input = screen.getByRole('textbox', { name: 'Canvas name' })
    await user.clear(input)
    await user.click(input)
    await user.paste('x'.repeat(61))
    await user.keyboard('{Enter}')

    expect(await screen.findByRole('alert')).toHaveTextContent(
      'Use at most 60 characters.'
    )
    expect(input).toHaveAttribute('aria-invalid', 'true')
    expect(server.calls.some((c) => c.method === 'PATCH')).toBe(false)
  })

  it('accepts exactly 60 characters', async () => {
    const user = userEvent.setup()
    const server = newServer([{ n: 1, name: 'Old' }])
    renderSheet(server)

    await openMenu(user, 'Old')
    await user.click(await screen.findByRole('menuitem', { name: 'Rename' }))
    const input = screen.getByRole('textbox', { name: 'Canvas name' })
    await user.clear(input)
    await user.click(input)
    await user.paste('y'.repeat(60))
    await user.keyboard('{Enter}')

    await waitFor(() =>
      expect(server.calls.find((c) => c.method === 'PATCH')?.body).toEqual({
        name: 'y'.repeat(60),
        version: 1,
      })
    )
  })

  it('shows the latest name when another tab renamed it first, and lets the viewer save again', async () => {
    const user = userEvent.setup()
    const server = newServer([{ n: 1, name: 'Old', version: 1 }])
    renderSheet(server)
    await openMenu(user, 'Old')
    await user.click(await screen.findByRole('menuitem', { name: 'Rename' }))
    // Another tab renames it while the input is open.
    server.canvases[0].name = 'From the other tab'
    server.canvases[0].version = 2

    const input = screen.getByRole('textbox', { name: 'Canvas name' })
    await user.clear(input)
    await user.type(input, 'Mine{Enter}')

    expect(await screen.findByRole('alert')).toHaveTextContent(
      /renamed elsewhere/
    )
    expect(input).toHaveValue('From the other tab')

    await user.clear(input)
    await user.type(input, 'Mine{Enter}')
    await waitFor(() =>
      expect(server.canvases[0]).toMatchObject({ name: 'Mine', version: 3 })
    )
  })

  it('says so when the canvas was deleted meanwhile', async () => {
    const user = userEvent.setup()
    const server = newServer([{ n: 1, name: 'Old' }])
    renderSheet(server)
    await openMenu(user, 'Old')
    await user.click(await screen.findByRole('menuitem', { name: 'Rename' }))
    server.failNext = {
      op: 'rename',
      status: 404,
      data: { code: 'IMAGE_NOT_FOUND' },
    }

    await user.type(
      screen.getByRole('textbox', { name: 'Canvas name' }),
      'x{Enter}'
    )
    expect(await screen.findByRole('alert')).toHaveTextContent(
      'That canvas no longer exists.'
    )
  })
})

describe('history panel: delete', () => {
  it('asks first, then deletes the canvas and keeps the images', async () => {
    const user = userEvent.setup()
    const server = newServer([
      { n: 1, name: 'Current', members: [1] },
      { n: 2, name: 'Old one', members: [2] },
    ])
    renderSheet(server)

    await openMenu(user, 'Old one')
    await user.click(await screen.findByRole('menuitem', { name: 'Delete' }))
    const dialog = await screen.findByRole('alertdialog')
    expect(within(dialog).getByText('Delete "Old one"?')).toBeInTheDocument()
    expect(server.calls.some((c) => c.method === 'DELETE')).toBe(false)

    await user.click(within(dialog).getByRole('button', { name: 'Delete' }))
    await waitFor(() =>
      expect(
        server.calls.some(
          (c) => c.method === 'DELETE' && c.url.endsWith(canvasId(2))
        )
      ).toBe(true)
    )
    await waitFor(() =>
      expect(toast.success).toHaveBeenCalledWith('Canvas deleted')
    )
    expect(
      screen.queryByRole('button', { name: /^Open canvas Old one/ })
    ).toBeNull()
  })

  it('warns that deleting the current canvas opens another one', async () => {
    const user = userEvent.setup()
    const server = newServer([
      { n: 1, name: 'Current', members: [1] },
      { n: 2, name: 'Other', members: [2], updatedAt: 1_700_000_000 },
    ])
    renderSheet(server)

    await openMenu(user, 'Current')
    await user.click(await screen.findByRole('menuitem', { name: 'Delete' }))
    const dialog = await screen.findByRole('alertdialog')
    expect(dialog).toHaveTextContent(/most recent other canvas opens/)

    await user.click(within(dialog).getByRole('button', { name: 'Delete' }))
    await waitFor(() =>
      expect(toast.success).toHaveBeenCalledWith(
        'Canvas deleted. Another canvas is open now.'
      )
    )
  })

  it('keeps the canvas and reports a failure', async () => {
    const user = userEvent.setup()
    const server = newServer([
      { n: 1, name: 'A' },
      { n: 2, name: 'B' },
    ])
    renderSheet(server)
    server.failNext = {
      op: 'delete',
      status: 500,
      data: { code: 'IMAGE_INTERNAL' },
    }

    await openMenu(user, 'B')
    await user.click(await screen.findByRole('menuitem', { name: 'Delete' }))
    const dialog = await screen.findByRole('alertdialog')
    await user.click(within(dialog).getByRole('button', { name: 'Delete' }))

    await waitFor(() =>
      expect(toast.error).toHaveBeenCalledWith("Couldn't delete the canvas.")
    )
    expect(rowOf('B')).toBeInTheDocument()
  })

  it('does not delete anything when the confirmation is canceled', async () => {
    const user = userEvent.setup()
    const server = newServer([
      { n: 1, name: 'A' },
      { n: 2, name: 'B' },
    ])
    renderSheet(server)

    await openMenu(user, 'B')
    await user.click(await screen.findByRole('menuitem', { name: 'Delete' }))
    await user.click(
      within(await screen.findByRole('alertdialog')).getByRole('button', {
        name: 'Cancel',
      })
    )

    expect(server.calls.some((c) => c.method === 'DELETE')).toBe(false)
  })
})
