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
import { render, screen } from '@testing-library/react'
import type { ReactNode } from 'react'
import { beforeEach, describe, expect, it, vi } from 'vitest'

import { markReturnToImages } from '@/features/images/lib/image-onboarding'

import { BackToImages } from '../components/back-to-images'

vi.mock('@tanstack/react-router', () => ({
  Link: (props: { to: string; children?: ReactNode }) => (
    <a href={props.to}>{props.children}</a>
  ),
}))

beforeEach(() => window.sessionStorage.clear())

describe('Back to Images on the wallet', () => {
  it('shows the button after a successful top-up that started on the image pages, and clears the marker', () => {
    markReturnToImages()
    render(<BackToImages toppedUp />)

    expect(screen.getByRole('link', { name: 'Back to Images' })).toHaveAttribute(
      'href',
      '/images/gallery'
    )
    expect(window.sessionStorage.getItem('return_to')).toBeNull()
  })

  it('waits for the top-up before showing and keeps the marker meanwhile', () => {
    markReturnToImages()
    const view = render(<BackToImages toppedUp={false} />)
    expect(screen.queryByRole('link', { name: 'Back to Images' })).toBeNull()
    expect(window.sessionStorage.getItem('return_to')).not.toBeNull()

    view.rerender(<BackToImages toppedUp />)
    expect(screen.getByRole('link', { name: 'Back to Images' })).toBeInTheDocument()
  })

  it('stays hidden when the marker is older than two hours', () => {
    markReturnToImages(Date.now() - 3 * 60 * 60 * 1000)
    render(<BackToImages toppedUp />)
    expect(screen.queryByRole('link', { name: 'Back to Images' })).toBeNull()
    expect(window.sessionStorage.getItem('return_to')).toBeNull()
  })

  it('stays hidden without the marker, even after a top-up', () => {
    render(<BackToImages toppedUp />)
    expect(screen.queryByRole('link', { name: 'Back to Images' })).toBeNull()
  })

  it('keeps showing for this visit after the marker was cleared', () => {
    markReturnToImages()
    const view = render(<BackToImages toppedUp />)
    view.rerender(<BackToImages toppedUp />)
    expect(screen.getByRole('link', { name: 'Back to Images' })).toBeInTheDocument()
  })
})
