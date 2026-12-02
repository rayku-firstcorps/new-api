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
import { describe, expect, test } from 'vitest'

import {
  isBareHostname,
  isValidLocalDir,
  isValidModelName,
  isValidQuality,
  isValidS3Bucket,
  isValidS3Credential,
  isValidS3Endpoint,
  isValidS3Prefix,
  isValidS3Region,
  isValidSize,
} from '../lib/validators'

describe('isValidSize', () => {
  test.each(['auto', '1024x1024', '512x768', '4096x2160'])(
    'accepts %s',
    (size) => expect(isValidSize(size)).toBe(true)
  )
  test.each([
    '',
    '1024',
    '1024X1024',
    '10x10x10',
    '99999x1',
    '1024 x1024',
    'x1024',
  ])('rejects %j', (size) => expect(isValidSize(size)).toBe(false))
})

describe('isValidQuality', () => {
  test('accepts the allow-listed tiers only', () => {
    expect(isValidQuality('hd')).toBe(true)
    expect(isValidQuality('ultra')).toBe(false)
    expect(isValidQuality('')).toBe(false)
  })
})

describe('isBareHostname', () => {
  test.each(['images.example.com', 'cdn-1.example.co.uk', 'a.b'])(
    'accepts %s',
    (host) => expect(isBareHostname(host)).toBe(true)
  )
  test.each([
    'localhost',
    'Images.Example.com',
    'https://images.example.com',
    'images.example.com:8443',
    'images.example.com/path',
    '*.example.com',
    '-bad.example.com',
    'bad-.example.com',
    'a..b',
    '',
    `${'a'.repeat(64)}.com`,
  ])('rejects %j', (host) => expect(isBareHostname(host)).toBe(false))
})

describe('isValidModelName', () => {
  test('keeps the name exactly as typed', () => {
    expect(isValidModelName('gpt-image-1')).toBe(true)
    expect(isValidModelName(' gpt-image-1')).toBe(false)
    expect(isValidModelName('gpt-image-1 ')).toBe(false)
    expect(isValidModelName('')).toBe(false)
  })
  test('counts characters, not bytes, against the 128 limit', () => {
    expect(isValidModelName('图'.repeat(128))).toBe(true)
    expect(isValidModelName('图'.repeat(129))).toBe(false)
  })
})

describe('isValidLocalDir', () => {
  test('rejects blank, NUL and over-long directories', () => {
    expect(isValidLocalDir('image-studio')).toBe(true)
    expect(isValidLocalDir('/var/data/images')).toBe(true)
    expect(isValidLocalDir('   ')).toBe(false)
    expect(isValidLocalDir('a\0b')).toBe(false)
    expect(isValidLocalDir('a'.repeat(513))).toBe(false)
  })
})

describe('isValidS3Endpoint', () => {
  test.each([
    '',
    'https://s3.example.com',
    'http://127.0.0.1:9000',
    'https://s3.example.com/',
  ])('accepts %j', (value) => expect(isValidS3Endpoint(value)).toBe(true))
  test.each([
    'ftp://s3.example.com',
    's3.example.com',
    'https://s3.example.com/bucket',
    'https://s3.example.com?x=1',
    'https://s3.example.com#frag',
    'https://user:pass@s3.example.com',
    'javascript:alert(1)',
    `https://${'a'.repeat(520)}.com`,
  ])('rejects %j', (value) => expect(isValidS3Endpoint(value)).toBe(false))
})

describe('S3 names', () => {
  test('region allows letters, digits and hyphens only', () => {
    expect(isValidS3Region('')).toBe(true)
    expect(isValidS3Region('us-east-1')).toBe(true)
    expect(isValidS3Region('us_east_1')).toBe(false)
    expect(isValidS3Region('a'.repeat(65))).toBe(false)
  })
  test('bucket follows the lower-case bucket naming rule', () => {
    expect(isValidS3Bucket('')).toBe(true)
    expect(isValidS3Bucket('my-bucket.images')).toBe(true)
    expect(isValidS3Bucket('My-Bucket')).toBe(false)
    expect(isValidS3Bucket('ab')).toBe(false)
    expect(isValidS3Bucket('-bucket')).toBe(false)
  })
  test('prefix allows folders but never ".." or other characters', () => {
    expect(isValidS3Prefix('')).toBe(true)
    expect(isValidS3Prefix('images/2026/')).toBe(true)
    expect(isValidS3Prefix('../etc')).toBe(false)
    expect(isValidS3Prefix('a b')).toBe(false)
    expect(isValidS3Prefix('a'.repeat(201))).toBe(false)
  })
  test('credentials must be a single line within 512 characters', () => {
    expect(isValidS3Credential('AKIA0000')).toBe(true)
    expect(isValidS3Credential('line1\nline2')).toBe(false)
    expect(isValidS3Credential('a\rb')).toBe(false)
    expect(isValidS3Credential('a\0b')).toBe(false)
    expect(isValidS3Credential('a'.repeat(513))).toBe(false)
  })
})
