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
import { act, renderHook } from '@testing-library/react'
import { describe, expect, it } from 'vitest'

import { useImageComposer } from '../hooks/use-image-composer'
import type { ImageModelConfig } from '../types'

const wide: ImageModelConfig = {
  model: 'gpt-image-2',
  sizes: ['1024x1024', '1536x1024'],
  qualities: ['low', 'high'],
  maxImages: 4,
  supportsEdit: true,
}
const basic: ImageModelConfig = {
  model: 'basic-image',
  sizes: ['512x512'],
  qualities: ['auto'],
  maxImages: 1,
  supportsEdit: false,
}

function setup(models: ImageModelConfig[] = [wide, basic]) {
  return renderHook(() => useImageComposer({ models, maxPromptChars: 20 }))
}

describe('useImageComposer', () => {
  it('starts on the first model with its first size and quality and one image', () => {
    const { result } = setup()
    expect(result.current.params).toMatchObject({
      model: 'gpt-image-2',
      size: '1024x1024',
      quality: 'low',
      count: 1,
      sourceRef: null,
    })
  })

  it('keeps the prompt and reports what changed when the new model lacks the chosen values', () => {
    const { result } = setup()
    act(() => {
      result.current.setPrompt('a red kite')
      result.current.setSize('1536x1024')
      result.current.setCount(3)
      result.current.setSourceRef('img_abcdefghij0123456789')
    })

    act(() => result.current.setModel('basic-image'))

    expect(result.current.params).toMatchObject({
      model: 'basic-image',
      prompt: 'a red kite',
      size: '512x512',
      quality: 'auto',
      count: 1,
      sourceRef: null,
    })
    expect(result.current.changed).toEqual([
      'size',
      'quality',
      'count',
      'sourceRef',
    ])
  })

  it('hides validation errors until the first submit attempt', () => {
    const { result } = setup()
    expect(result.current.errors).toEqual({})

    let valid = true
    act(() => {
      valid = result.current.validate()
    })

    expect(valid).toBe(false)
    expect(result.current.errors.prompt).toBe('prompt_required')
  })

  it('rejects a prompt longer than the limit in characters, not bytes', () => {
    const { result } = setup()
    act(() => result.current.setPrompt('😀'.repeat(21)))
    act(() => {
      result.current.validate()
    })
    expect(result.current.errors.prompt).toBe('prompt_too_long')

    act(() => result.current.setPrompt('😀'.repeat(20)))
    expect(result.current.isValid).toBe(true)
  })

  it('fills the form from a job without losing unrelated values', () => {
    const { result } = setup()
    act(() =>
      result.current.applyParams({
        prompt: 'again',
        model: 'gpt-image-2',
        size: '1536x1024',
        quality: 'high',
        count: 2,
        sourceRef: 'tpl_4',
      })
    )
    expect(result.current.params).toMatchObject({
      prompt: 'again',
      size: '1536x1024',
      quality: 'high',
      count: 2,
      sourceRef: 'tpl_4',
    })
  })

  it('falls back to the first model when the chosen one is no longer available', () => {
    const { result, rerender } = renderHook(
      (props: { models: ImageModelConfig[] }) =>
        useImageComposer({ models: props.models, maxPromptChars: 100 }),
      { initialProps: { models: [wide, basic] } }
    )
    act(() => result.current.setModel('basic-image'))
    rerender({ models: [wide] })
    expect(result.current.params.model).toBe('gpt-image-2')
  })

  it('has no model and invalid params when the list is empty', () => {
    const { result } = setup([])
    expect(result.current.model).toBeUndefined()
    expect(result.current.isValid).toBe(false)
  })
})
