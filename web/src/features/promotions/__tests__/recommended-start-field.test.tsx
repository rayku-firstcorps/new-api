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
import { cleanup, render, screen } from '@testing-library/react'
import { afterEach, describe, expect, test } from 'vitest'

import { RecommendedStartField } from '../components/recommended-start-field'

afterEach(cleanup)

describe('RecommendedStartField', () => {
  test('shows the current option and the helper text that says it never redirects', () => {
    render(<RecommendedStartField value='images' onChange={() => {}} />)
    expect(
      screen.getByRole('combobox', { name: 'Recommended start' })
    ).toBeTruthy()
    expect(screen.getByText('Gallery')).toBeTruthy()
    expect(
      screen.getByText(
        'Only decides which option is listed first and preselected on the post-sign-up chooser.'
      )
    ).toBeTruthy()
  })

  test('shows the "no recommendation" label for the default value', () => {
    render(<RecommendedStartField value='none' onChange={() => {}} />)
    expect(screen.getByText('No recommendation')).toBeTruthy()
  })
})
