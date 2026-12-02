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

import { IMAGE_MAX_SOURCES } from '../constants'
import {
  addImageLink,
  checkImageLink,
  linkMapOf,
  removeImageFromLinks,
  removeImageLink,
  wouldCreateCycle,
} from '../lib/image-links'
import type { ImageLinkMap } from '../types'
import { must } from './test-utils'

const ids = (n: number) =>
  Array.from({ length: n }, (_, i) => `img_${String(i).padStart(20, '0')}`)
const known = (list: string[]) => new Set(list)

describe('linkMapOf', () => {
  it('keeps order and leaves out images without sources', () => {
    const map = linkMapOf([
      { id: 'c', sourceImageIds: ['a', 'b'] },
      { id: 'a', sourceImageIds: [] },
    ])
    expect(map).toEqual({ c: ['a', 'b'] })
  })
  it('copies the lists', () => {
    const src = ['a']
    const map = linkMapOf([{ id: 'b', sourceImageIds: src }])
    src.push('x')
    expect(map.b).toEqual(['a'])
  })
})

describe('wouldCreateCycle', () => {
  it('is true for a self link', () => {
    expect(wouldCreateCycle({}, 'a', 'a')).toBe(true)
  })
  it('finds a direct and a long cycle', () => {
    const [a, b, c, d, e] = ids(5) as [string, string, string, string, string]
    const links: ImageLinkMap = { [b]: [a], [c]: [b], [d]: [c], [e]: [d] }
    expect(wouldCreateCycle(links, b, a)).toBe(true)
    expect(wouldCreateCycle(links, e, a)).toBe(true)
    expect(wouldCreateCycle(links, a, e)).toBe(false)
  })
  it('is false for diamonds and unrelated nodes', () => {
    const [a, b, c, d, x] = ids(5) as [string, string, string, string, string]
    const links: ImageLinkMap = { [b]: [a], [c]: [a], [d]: [b, c] }
    expect(wouldCreateCycle(links, a, d)).toBe(false)
    expect(wouldCreateCycle(links, b, c)).toBe(false)
    expect(wouldCreateCycle(links, x, a)).toBe(false)
  })
  it('terminates on a map that already has a loop', () => {
    expect(wouldCreateCycle({ a: ['b'], b: ['a'] }, 'a', 'z')).toBe(false)
  })
  it('handles a very long chain', () => {
    const chain = ids(2000)
    const links: Record<string, string[]> = {}
    for (let i = 1; i < chain.length; i++) {
      links[must(chain[i])] = [must(chain[i - 1])]
    }
    expect(wouldCreateCycle(links, must(chain[1999]), must(chain[0]))).toBe(
      true
    )
    expect(wouldCreateCycle(links, must(chain[0]), must(chain[1999]))).toBe(
      false
    )
  })
})

describe('checkImageLink', () => {
  const [a, b, c] = ids(3) as [string, string, string]
  const all = known([a, b, c])

  it('accepts a new link', () => {
    expect(checkImageLink({}, all, a, b)).toEqual({ ok: true })
  })
  it('refuses a self link first', () => {
    expect(checkImageLink({}, known([]), a, a)).toEqual({
      ok: false,
      error: 'link_self',
    })
  })
  it('refuses an unknown end', () => {
    expect(checkImageLink({}, known([a]), a, b)).toEqual({
      ok: false,
      error: 'link_missing',
    })
    expect(checkImageLink({}, known([b]), a, b)).toEqual({
      ok: false,
      error: 'link_missing',
    })
  })
  it('refuses a duplicate', () => {
    expect(checkImageLink({ [b]: [a] }, all, a, b)).toEqual({
      ok: false,
      error: 'link_exists',
    })
  })
  it('refuses a cycle', () => {
    expect(checkImageLink({ [b]: [a], [c]: [b] }, all, c, a)).toEqual({
      ok: false,
      error: 'link_cycle',
    })
  })
  it('allows the limit itself and refuses one more', () => {
    const list = ids(IMAGE_MAX_SOURCES + 2)
    const target = must(list[0])
    const set = known(list)
    const seven = list.slice(1, IMAGE_MAX_SOURCES)
    expect(seven).toHaveLength(IMAGE_MAX_SOURCES - 1)
    expect(
      checkImageLink(
        { [target]: seven },
        set,
        must(list[IMAGE_MAX_SOURCES]),
        target
      )
    ).toEqual({
      ok: true,
    })
    const full = [...seven, must(list[IMAGE_MAX_SOURCES])]
    expect(
      checkImageLink(
        { [target]: full },
        set,
        must(list[IMAGE_MAX_SOURCES + 1]),
        target
      )
    ).toEqual({
      ok: false,
      error: 'link_limit',
    })
  })
  it('allows several results of one source and diamonds', () => {
    expect(checkImageLink({ [b]: [a] }, all, a, c)).toEqual({ ok: true })
    expect(
      checkImageLink({ [b]: [a], [c]: [a] }, known([a, b, c, 'd']), b, 'd')
    ).toEqual({
      ok: true,
    })
  })
})

describe('addImageLink / removeImageLink / removeImageFromLinks', () => {
  it('appends in order and never mutates', () => {
    const base: ImageLinkMap = { c: ['a'] }
    const next = addImageLink(base, 'b', 'c')
    expect(next).toEqual({ c: ['a', 'b'] })
    expect(base).toEqual({ c: ['a'] })
    expect(addImageLink(next, 'b', 'c')).toBe(next)
  })
  it('removes one link and drops the entry with the last source', () => {
    const base: ImageLinkMap = { c: ['a', 'b'] }
    const one = removeImageLink(base, 'a', 'c')
    expect(one).toEqual({ c: ['b'] })
    expect(removeImageLink(one, 'b', 'c')).toEqual({})
    expect(base).toEqual({ c: ['a', 'b'] })
    expect(removeImageLink(base, 'z', 'c')).toBe(base)
  })
  it('removes an image from every list, as a source and as a target', () => {
    const base: ImageLinkMap = { b: ['a'], c: ['a', 'b'], d: ['x'], a: ['q'] }
    expect(removeImageFromLinks(base, 'a')).toEqual({ c: ['b'], d: ['x'] })
    expect(removeImageFromLinks(base, 'missing')).toEqual(base)
    expect(base.c).toEqual(['a', 'b'])
  })
})
