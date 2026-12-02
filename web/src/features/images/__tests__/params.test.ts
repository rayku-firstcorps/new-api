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

import {
  IMAGE_PARAM_ERROR_FIELD,
  coerceParamsForModel,
  defaultImageParams,
  paramsSignature,
  promptLength,
  validateImageParams,
} from '../lib/images'
import type { ImageModelConfig, ImageParams } from '../types'

const model: ImageModelConfig = {
  model: 'test-image-1',
  sizes: ['1024x1024', '1536x1024'],
  qualities: ['standard', 'hd'],
  maxImages: 4,
  supportsEdit: true,
}
const other: ImageModelConfig = {
  model: 'test-image-2',
  sizes: ['512x512'],
  qualities: ['auto'],
  maxImages: 1,
  supportsEdit: false,
}
const params: ImageParams = {
  model: model.model,
  prompt: 'A watercolor lighthouse',
  size: '1024x1024',
  quality: 'standard',
  count: 1,
  sourceRef: null,
}

describe('defaultImageParams', () => {
  it('uses the first size and quality and one image', () => {
    expect(defaultImageParams(model)).toEqual({
      model: 'test-image-1',
      prompt: '',
      size: '1024x1024',
      quality: 'standard',
      count: 1,
      sourceRef: null,
    })
  })

  it('works for a model that lists no size or quality', () => {
    const bare = { ...model, sizes: [], qualities: [] }
    expect(defaultImageParams(bare)).toMatchObject({ size: '', quality: '' })
  })
})

describe('coerceParamsForModel', () => {
  it('keeps the prompt and everything the new model supports', () => {
    const p = { ...params, prompt: 'keep me', size: '1536x1024', count: 3 }
    const res = coerceParamsForModel(p, { ...model, model: 'test-image-3' })
    expect(res.changed).toEqual([])
    expect(res.params).toEqual({ ...p, model: 'test-image-3' })
  })

  it('falls back and reports every changed field in a stable order', () => {
    const p: ImageParams = {
      ...params,
      prompt: 'keep me',
      size: '1536x1024',
      quality: 'hd',
      count: 3,
      sourceRef: 'img_aaaaaaaaaaaaaaaaaaaa',
    }
    const res = coerceParamsForModel(p, other)
    expect(res.changed).toEqual(['size', 'quality', 'count', 'sourceRef'])
    expect(res.params).toEqual({
      model: 'test-image-2',
      prompt: 'keep me',
      size: '512x512',
      quality: 'auto',
      count: 1,
      sourceRef: null,
    })
  })

  it('keeps the source for a model that can edit', () => {
    const p = { ...params, sourceRef: 'tpl_12' }
    expect(coerceParamsForModel(p, model).params.sourceRef).toBe('tpl_12')
  })
})

describe('validateImageParams', () => {
  it('accepts valid params', () => {
    expect(validateImageParams(params, model)).toEqual({})
  })

  it('rejects an empty or whitespace-only prompt', () => {
    expect(validateImageParams({ ...params, prompt: '' }, model).prompt).toBe(
      'prompt_required'
    )
    expect(
      validateImageParams({ ...params, prompt: ' \n\t ' }, model).prompt
    ).toBe('prompt_required')
  })

  it('counts characters, not UTF-16 units: emoji and Chinese are one each', () => {
    const limits = { maxPromptChars: 100 }
    const emoji = '😀'.repeat(100)
    expect(emoji.length).toBe(200)
    expect(promptLength(emoji)).toBe(100)
    expect(
      validateImageParams({ ...params, prompt: emoji }, model, limits)
    ).toEqual({})
    expect(
      validateImageParams({ ...params, prompt: `${emoji}😀` }, model, limits)
        .prompt
    ).toBe('prompt_too_long')
    const zh = '灯塔'.repeat(50)
    expect(
      validateImageParams({ ...params, prompt: zh }, model, limits)
    ).toEqual({})
    expect(
      validateImageParams({ ...params, prompt: `${zh}塔` }, model, limits)
        .prompt
    ).toBe('prompt_too_long')
  })

  it('checks size, quality and count against the model', () => {
    expect(validateImageParams({ ...params, size: '1x1' }, model).size).toBe(
      'size_unsupported'
    )
    expect(
      validateImageParams({ ...params, quality: 'ultra' }, model).quality
    ).toBe('quality_unsupported')
    for (const count of [0, 5, -1, 1.5, Number.NaN]) {
      expect(validateImageParams({ ...params, count }, model).count).toBe(
        'count_out_of_range'
      )
    }
    expect(
      validateImageParams({ ...params, count: 4 }, model).count
    ).toBeUndefined()
  })

  it('rejects an edit source for a model that cannot edit', () => {
    const p = {
      ...params,
      model: other.model,
      size: '512x512',
      quality: 'auto',
      sourceRef: 'img_aaaaaaaaaaaaaaaaaaaa',
    }
    expect(validateImageParams(p, other).sourceRef).toBe('source_unsupported')
    expect(validateImageParams({ ...p, sourceRef: null }, other)).toEqual({})
  })

  it('reports an unavailable model and still checks the prompt', () => {
    expect(validateImageParams(params, undefined)).toEqual({
      model: 'model_unavailable',
    })
    expect(validateImageParams({ ...params, prompt: '' }, undefined)).toEqual({
      prompt: 'prompt_required',
      model: 'model_unavailable',
    })
  })

  it('maps every error code to a form field', () => {
    for (const field of Object.values(IMAGE_PARAM_ERROR_FIELD)) {
      expect(field).toBeTruthy()
    }
    expect(Object.keys(IMAGE_PARAM_ERROR_FIELD)).toHaveLength(7)
  })
})

describe('paramsSignature', () => {
  it('is stable for equal params and changes with every param', () => {
    const sig = paramsSignature(params)
    expect(paramsSignature({ ...params })).toBe(sig)
    for (const change of [
      { prompt: 'x' },
      { size: '1536x1024' },
      { quality: 'hd' },
      { count: 2 },
      { sourceRef: 'img_aaaaaaaaaaaaaaaaaaaa' },
      { model: 'other' },
    ]) {
      expect(paramsSignature({ ...params, ...change })).not.toBe(sig)
    }
  })
})
