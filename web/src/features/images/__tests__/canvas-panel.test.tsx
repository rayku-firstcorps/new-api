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
import { render, screen, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import type { ReactNode } from 'react'
import { beforeEach, describe, expect, it, vi } from 'vitest'

import {
  CanvasPanel,
  type CanvasPanelProps,
} from '../components/canvas/canvas-panel'
import type { GhostActions } from '../components/canvas/ghost-node'
import { autoLayout, buildCanvasGraph } from '../lib/image-graph'
import type { GeneratedImage, ImageJob } from '../types'

const toast = vi.hoisted(() => ({
  error: vi.fn(),
  success: vi.fn(),
  info: vi.fn(),
}))
vi.mock('sonner', () => ({ toast: Object.assign(vi.fn(), toast) }))
vi.mock('@tanstack/react-router', () => ({
  Link: (props: { to: string; children?: ReactNode }) => (
    <a href={props.to}>{props.children}</a>
  ),
}))

const id = (n: number) => `img_${String(n).padStart(20, 'a')}`

function image(n: number, sources: number[] = []): GeneratedImage {
  return {
    id: id(n),
    jobId: null,
    createdAt: new Date(Date.UTC(2026, 11, 2, 10, n)).toISOString(),
    model: 'm',
    prompt: `prompt ${n}`,
    kind: sources.length > 0 ? 'edit' : 'generate',
    sourceImageIds: sources.map(id),
    size: '1024x1024',
    quality: 'standard',
    width: 1024,
    height: 1024,
    format: 'png',
    thumbUrl: '',
    url: '',
    bytes: null,
    favorite: false,
    sample: false,
    quota: null,
    requestId: null,
  }
}

function job(
  n: number,
  status: ImageJob['status'],
  reason = null as ImageJob['failureReason']
): ImageJob {
  return {
    id: `job_${String(n).padStart(20, 'a')}`,
    createdAt: new Date(Date.UTC(2026, 11, 2, 11, n)).toISOString(),
    kind: 'generate',
    status,
    failureReason: reason,
    prompt: `request ${n}`,
    model: 'm',
    size: '1024x1024',
    quality: 'standard',
    count: 1,
    sourceRef: null,
    canvasId: null,
    requestId: null,
    quota: null,
    resultRefs: [],
    startedAt: null,
    finishedAt: null,
  }
}

const jobActions = (): GhostActions => ({
  stalledIds: new Set(),
  onCancel: vi.fn(),
  onRetry: vi.fn(),
  onCheck: vi.fn(),
  onEditPrompt: vi.fn(),
  onDismiss: vi.fn(),
})

/** A chain 1 -> 2 -> 3 and a lone image 4. */
const IMAGES = [image(1), image(2, [1]), image(3, [2]), image(4)]

function setup(patch: Partial<CanvasPanelProps> = {}, jobs: ImageJob[] = []) {
  const images = patch.images ?? IMAGES
  const props: CanvasPanelProps = {
    status: 'ready',
    onRetry: vi.fn(),
    graph: buildCanvasGraph(images, jobs),
    images,
    link: vi.fn(async () => ({ ok: true as const })),
    unlink: vi.fn(async () => ({ ok: true as const })),
    positions: {},
    onMove: vi.fn(),
    onTidy: vi.fn(),
    hosts: [],
    canEdit: true,
    readOnly: false,
    canvasKey: 'cnv_aaaaaaaaaaaaaaaaaaaa',
    memberIds: new Set(images.map((i) => i.id)),
    missingCount: 0,
    onOpen: vi.fn(),
    onEdit: vi.fn(),
    onRemove: vi.fn(),
    onAddSources: vi.fn(),
    jobActions: jobActions(),
    ...patch,
  }
  const view = render(<CanvasPanel {...props} />)
  return { props, view, user: userEvent.setup() }
}

const openButton = (n: number) =>
  screen.getByRole('button', {
    name: new RegExp(`^Open image: prompt ${n}\\b`),
  })

beforeEach(() => {
  toast.error.mockClear()
  toast.success.mockClear()
})

describe('CanvasPanel graph', () => {
  it('marks only the end of the chain as the final output, in words and not by colour only', () => {
    setup()
    expect(screen.getAllByText('Final')).toHaveLength(1)
    expect(openButton(3)).toHaveAccessibleName(/final output/)
    expect(openButton(2)).not.toHaveAccessibleName(/final output/)
    expect(openButton(2)).toHaveAccessibleName(/linked from “prompt 1”/)
    expect(openButton(2)).toHaveAccessibleName(/level 1/)
  })

  it('names the kind of an upload, a showcase image and an edit with text badges', () => {
    const upload = { ...image(5), kind: 'upload' as const }
    const showcase = { ...image(6), sample: true }
    setup({ images: [upload, showcase, image(7, [5])] })
    expect(screen.getAllByText('Uploaded').length).toBeGreaterThan(0)
    expect(screen.getByText('Showcase')).toBeInTheDocument()
    expect(screen.getByText('Edited')).toBeInTheDocument()
  })

  it('opens the image detail when a node is activated from the keyboard', async () => {
    const { props, user } = setup()
    openButton(2).focus()
    await user.keyboard('{Enter}')
    expect(props.onOpen).toHaveBeenCalledWith(id(2))
  })

  it('offers Edit only when the selected model can edit', async () => {
    const { props, user } = setup()
    await user.click(
      screen.getByRole('button', { name: 'Edit this image: prompt 3' })
    )
    expect(props.onEdit).toHaveBeenCalledWith(
      expect.objectContaining({ id: id(3) })
    )
  })

  it('has no Edit button when the model cannot edit', () => {
    setup({ canEdit: false })
    expect(
      screen.queryByRole('button', { name: /^Edit this image/ })
    ).toBeNull()
  })

  it('shows a loading state, an error state with a retry, and nothing else', async () => {
    const { props, user, view } = setup({ status: 'error' })
    await user.click(screen.getByRole('button', { name: 'Retry' }))
    expect(props.onRetry).toHaveBeenCalledTimes(1)
    view.unmount()
    setup({ status: 'loading' })
    expect(
      screen.getByRole('status', { name: 'Loading the canvas...' })
    ).toBeInTheDocument()
  })

  it('says how many members are no longer available', () => {
    setup({ missingCount: 2 })
    expect(
      screen.getByText(
        'Some images on this canvas are no longer available (2).'
      )
    ).toBeInTheDocument()
  })
})

describe('CanvasPanel empty and read-only', () => {
  it('collapses to a short guidance card when nothing is on the canvas', () => {
    setup({ images: [], graph: buildCanvasGraph([]) })
    expect(screen.getByText('Your canvas is empty')).toBeInTheDocument()
    expect(screen.queryByRole('toolbar')).toBeNull()
    expect(
      screen.getByRole('link', { name: 'Browse the gallery' })
    ).toHaveAttribute('href', '/images/gallery')
  })

  it('asks a visitor to sign in and gives nodes no link or menu controls', () => {
    setup({ images: [], graph: buildCanvasGraph([]), readOnly: true })
    expect(screen.getByText('Sign in to use the canvas')).toBeInTheDocument()
    setup({ readOnly: true })
    expect(
      screen.queryByRole('button', { name: /^Link from this image/ })
    ).toBeNull()
    expect(screen.queryByRole('button', { name: /^More actions/ })).toBeNull()
    expect(screen.queryByRole('button', { name: /^Unlink / })).toBeNull()
  })
})

describe('CanvasPanel linking', () => {
  it('links two images with the keyboard: L on a node, then choose the other one', async () => {
    const { props, user } = setup()
    openButton(4).focus()
    await user.keyboard('l')
    expect(
      screen.getByText('Choose the image this one leads to')
    ).toBeInTheDocument()

    await user.click(screen.getByRole('button', { name: 'Link to prompt 1' }))
    expect(props.link).toHaveBeenCalledWith(id(4), id(1))
    expect(screen.queryByText('Choose the image this one leads to')).toBeNull()
  })

  it('links by dragging from the round handle of a node onto another node', async () => {
    const { props, view, user } = setup()
    const from = openButton(4).closest('[data-canvas-node]') as HTMLElement
    const to = openButton(1).closest('[data-canvas-node]') as HTMLElement
    const handle = from.querySelector('[data-port="out"]') as HTMLElement
    document.elementFromPoint = vi.fn(() => to.querySelector('button'))

    await user.pointer([
      {
        keys: '[MouseLeft>]',
        target: handle,
        coords: { clientX: 10, clientY: 10 },
      },
      { coords: { clientX: 80, clientY: 40 } },
      { keys: '[/MouseLeft]' },
    ])
    expect(props.link).toHaveBeenCalledWith(id(4), id(1))
    view.unmount()
  })

  it('drops a handle drag that ends on empty canvas without linking', async () => {
    const { props, user } = setup()
    const from = openButton(4).closest('[data-canvas-node]') as HTMLElement
    const handle = from.querySelector('[data-port="in"]') as HTMLElement
    document.elementFromPoint = vi.fn(() => null)

    await user.pointer([
      {
        keys: '[MouseLeft>]',
        target: handle,
        coords: { clientX: 10, clientY: 10 },
      },
      { coords: { clientX: 80, clientY: 40 } },
      { keys: '[/MouseLeft]' },
    ])
    expect(props.link).not.toHaveBeenCalled()
    expect(
      screen.queryByText('Choose the image that leads to this one')
    ).toBeNull()
  })

  it('refuses a link that would close a loop and says why, without calling the server', async () => {
    const { props, user } = setup()
    openButton(3).focus()
    await user.keyboard('l')

    const blocked = screen.getByRole('button', {
      name: /^Cannot link prompt 1/,
    })
    expect(blocked).toHaveAttribute('aria-disabled', 'true')
    expect(blocked).toHaveAccessibleName(/would make a loop/)
    await user.click(blocked)
    expect(props.link).not.toHaveBeenCalled()
    expect(toast.error).toHaveBeenCalledWith(
      'That link would make a loop: the other image already comes from this one.'
    )
  })

  it('leaves link mode with Escape and with the Cancel button', async () => {
    const { user } = setup()
    openButton(4).focus()
    await user.keyboard('l')
    await user.keyboard('{Escape}')
    expect(screen.queryByText('Choose the image this one leads to')).toBeNull()

    await user.keyboard('l')
    await user.click(screen.getByRole('button', { name: /^Cancel/ }))
    expect(screen.queryByText('Choose the image this one leads to')).toBeNull()
  })

  it('unlinks from the button at the middle of a wire', async () => {
    const { props, user } = setup()
    await user.click(
      screen.getByRole('button', { name: 'Unlink prompt 1 to prompt 2' })
    )
    expect(props.unlink).toHaveBeenCalledWith(id(1), id(2))
    expect(toast.success).toHaveBeenCalled()
  })

  it('names the rule that broke when the server refuses an unlink', async () => {
    const unlink = vi.fn(async () => ({
      ok: false as const,
      error: 'failed' as const,
    }))
    const { user } = setup({ unlink })
    await user.click(
      screen.getByRole('button', { name: 'Unlink prompt 2 to prompt 3' })
    )
    expect(toast.error).toHaveBeenCalledWith(
      "Couldn't change the link. Nothing was changed."
    )
  })
})

describe('CanvasPanel moving, viewport and tidy', () => {
  it('moves the focused node by 24 with Alt+Arrow', async () => {
    const graph = buildCanvasGraph(IMAGES)
    const start = autoLayout(graph).get(id(4))
    const { props, user } = setup({ graph })
    openButton(4).focus()
    await user.keyboard('{Alt>}{ArrowRight}{/Alt}')
    expect(props.onMove).toHaveBeenCalledWith(
      id(4),
      (start?.x ?? 0) + 24,
      start?.y
    )
  })

  it('opens the image on a click but moves it, without opening it, once dragged past 4 pixels', async () => {
    const graph = buildCanvasGraph(IMAGES)
    const start = autoLayout(graph).get(id(4))
    const { props, user } = setup({ graph })
    const node = openButton(4)

    await user.pointer([
      {
        keys: '[MouseLeft>]',
        target: node,
        coords: { clientX: 100, clientY: 100 },
      },
      { coords: { clientX: 102, clientY: 101 } },
      { keys: '[/MouseLeft]' },
    ])
    expect(props.onMove).not.toHaveBeenCalled()
    await user.click(node)
    expect(props.onOpen).toHaveBeenCalledWith(id(4))
    vi.mocked(props.onOpen).mockClear()

    await user.pointer([
      {
        keys: '[MouseLeft>]',
        target: node,
        coords: { clientX: 100, clientY: 100 },
      },
      { coords: { clientX: 140, clientY: 130 } },
      { keys: '[/MouseLeft]' },
    ])
    expect(props.onMove).toHaveBeenCalledTimes(1)
    expect(props.onMove).toHaveBeenCalledWith(
      id(4),
      (start?.x ?? 0) + 40,
      (start?.y ?? 0) + 30
    )
    expect(props.onOpen).not.toHaveBeenCalled()
  })

  it('zooms with + and - and resets with 0 when the canvas has focus', async () => {
    const { user } = setup()
    screen.getByRole('region', { name: 'Image canvas' }).focus()
    await user.keyboard('+')
    expect(
      screen.getByRole('button', { name: /^Zoom 125 percent/ })
    ).toBeInTheDocument()
    await user.keyboard('-')
    await user.keyboard('-')
    expect(
      screen.getByRole('button', { name: /^Zoom 80 percent/ })
    ).toBeInTheDocument()
    await user.keyboard('0')
    expect(
      screen.getByRole('button', { name: /^Zoom 100 percent/ })
    ).toBeInTheDocument()
  })

  it('does not start a pan or a zoom for keys typed in a menu of a node', async () => {
    const { user } = setup()
    await user.click(
      screen.getByRole('button', { name: 'More actions: prompt 4' })
    )
    await user.keyboard('+')
    expect(
      screen.getByRole('button', { name: /^Zoom 100 percent/ })
    ).toBeInTheDocument()
  })

  it('asks before tidying up moved nodes and keeps the layout when asked to', async () => {
    const { props, user } = setup({ positions: { [id(1)]: [5, 5] } })
    await user.click(screen.getByRole('button', { name: /^Tidy up:/ }))
    const dialog = await screen.findByRole('alertdialog')
    expect(within(dialog).getByText(/Moved nodes: 1/)).toBeInTheDocument()
    await user.click(
      within(dialog).getByRole('button', { name: 'Keep my layout' })
    )
    expect(props.onTidy).not.toHaveBeenCalled()

    await user.click(screen.getByRole('button', { name: /^Tidy up:/ }))
    const again = await screen.findByRole('alertdialog')
    await user.click(within(again).getByRole('button', { name: 'Tidy up' }))
    expect(props.onTidy).toHaveBeenCalledTimes(1)
  })

  it('tidies without a question when no node was moved', async () => {
    const { props, user } = setup()
    await user.click(screen.getByRole('button', { name: /^Tidy up:/ }))
    expect(screen.queryByRole('alertdialog')).toBeNull()
    expect(props.onTidy).not.toHaveBeenCalled()
  })
})

describe('CanvasPanel menus', () => {
  it('removes a node from the canvas from its More menu', async () => {
    const { props, user } = setup()
    await user.click(
      screen.getByRole('button', { name: 'More actions: prompt 4' })
    )
    await user.click(
      await screen.findByRole('menuitem', { name: 'Remove from canvas' })
    )
    expect(props.onRemove).toHaveBeenCalledWith(
      expect.objectContaining({ id: id(4) })
    )
  })

  it('lists the linked sources, unlinks one and adds the ones that are off the canvas', async () => {
    const onCanvas = [image(1), image(2, [1, 9])]
    const { props, user } = setup({ images: onCanvas })
    await user.click(
      screen.getByRole('button', { name: /^Linked sources of prompt 2 \(2\)/ })
    )
    await user.click(
      await screen.findByRole('menuitem', { name: 'Unlink prompt 1' })
    )
    expect(props.unlink).toHaveBeenCalledWith(id(1), id(2))

    await user.click(
      screen.getByRole('button', { name: /^Linked sources of prompt 2/ })
    )
    await user.click(
      await screen.findByRole('menuitem', { name: /^Add the linked images/ })
    )
    expect(props.onAddSources).toHaveBeenCalledWith([id(9)])
  })
})

describe('CanvasPanel request nodes', () => {
  it('shows a queued request with Cancel and a running one with Stop waiting', async () => {
    const actions = jobActions()
    const { user } = setup({ jobActions: actions, images: [image(1)] }, [
      job(1, 'queued'),
      job(2, 'running'),
    ])
    await user.click(
      screen.getByRole('button', { name: 'Cancel request: request 1' })
    )
    expect(actions.onCancel).toHaveBeenCalledWith(
      expect.objectContaining({ status: 'queued' })
    )
    await user.click(
      screen.getByRole('button', { name: 'Stop waiting for: request 2' })
    )
    expect(actions.onCancel).toHaveBeenCalledWith(
      expect.objectContaining({ status: 'running' })
    )
  })

  it('shows why a request failed and what can be done, never inviting a second charge when it may have been billed', async () => {
    const actions = jobActions()
    const { user } = setup({ jobActions: actions, images: [image(1)] }, [
      job(1, 'failed', 'storage_error'),
    ])
    expect(screen.getByText(/It may have been charged/)).toBeInTheDocument()
    expect(screen.queryByRole('button', { name: /^Try again/ })).toBeNull()
    expect(
      screen.getByRole('link', { name: 'Check usage log' })
    ).toBeInTheDocument()
    await user.click(
      screen.getByRole('button', { name: /^Dismiss failed request/ })
    )
    expect(actions.onDismiss).toHaveBeenCalledWith(
      expect.stringMatching(/^job_/)
    )
  })

  it('offers Try again after an upstream error', async () => {
    const actions = jobActions()
    const { user } = setup({ jobActions: actions, images: [image(1)] }, [
      job(1, 'failed', 'upstream_error'),
    ])
    await user.click(
      screen.getByRole('button', { name: 'Try again: request 1' })
    )
    expect(actions.onRetry).toHaveBeenCalledTimes(1)
  })
})
