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
import { describe, expect, it } from 'vitest'

import { buildApiSnippets } from '../lib/image-api-snippets'

describe('buildApiSnippets', () => {
  const input = {
    baseUrl: 'https://api.example.com/v1/',
    apiKeyPlaceholder: 'YOUR_API_KEY',
    model: 'gpt-image-2',
    size: '1024x1024',
    quality: 'high',
    count: 2,
    prompt: 'A fixed "example" prompt',
  }

  it('builds curl, Python and Node examples from the fixed example prompt and a placeholder key', () => {
    const snippets = buildApiSnippets(input)
    expect(snippets.map((s) => s.id)).toEqual(['curl', 'python', 'node'])
    for (const snippet of snippets) {
      expect(snippet.display).toContain('YOUR_API_KEY')
      expect(snippet.display).toContain('gpt-image-2')
      expect(snippet.display).toContain('api.example.com')
      expect(snippet.display).not.toContain('response_format')
    }
  })

  it('normalises the base address so /v1 is not doubled', () => {
    const python = buildApiSnippets(input)[1]?.display ?? ''
    expect(python).toContain('base_url="https://api.example.com/v1"')
  })

  it('leaves out an empty size and quality', () => {
    const node = buildApiSnippets({ ...input, size: '', quality: '' })[2]
    expect(node?.display).not.toContain('size')
    expect(node?.display).not.toContain('quality')
  })
})
