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
import { IMAGE_STUDIO_LIMITS, IMAGE_STUDIO_QUALITIES } from '../constants'

/**
 * Field checks that mirror `ValidateImageStudioOption` on the server, one function per rule so
 * the form schema and the tests share them.
 */

const SIZE_RE = /^[0-9]{2,4}x[0-9]{2,4}$/
const HOST_LABEL_RE = /^[a-z0-9]([a-z0-9-]{0,61}[a-z0-9])?$/
const S3_PREFIX_RE = /^[A-Za-z0-9._/-]*$/
const S3_REGION_RE = /^[A-Za-z0-9-]{1,64}$/
const S3_BUCKET_RE = /^[a-z0-9][a-z0-9.-]{1,61}[a-z0-9]$/

export function isValidSize(size: string): boolean {
  return size === 'auto' || SIZE_RE.test(size)
}

export function isValidQuality(quality: string): boolean {
  return (IMAGE_STUDIO_QUALITIES as readonly string[]).includes(quality)
}

/** A bare lower-case host name: no scheme, port, path or wildcard, at least two labels. */
export function isBareHostname(host: string): boolean {
  if (host === '' || host.length > 253) return false
  const labels = host.split('.')
  return (
    labels.length >= 2 && labels.every((label) => HOST_LABEL_RE.test(label))
  )
}

/** A model name is kept exactly as typed: no surrounding space, 1-128 characters. */
export function isValidModelName(name: string): boolean {
  return (
    name !== '' &&
    name === name.trim() &&
    [...name].length <= IMAGE_STUDIO_LIMITS.modelNameLength
  )
}

export function isValidLocalDir(dir: string): boolean {
  return (
    dir.trim() !== '' &&
    dir.length <= IMAGE_STUDIO_LIMITS.localDirLength &&
    !dir.includes('\0')
  )
}

/** Empty, or an http(s) origin with no credentials, query, fragment or path. */
export function isValidS3Endpoint(value: string): boolean {
  if (value === '') return true
  if (value.length > IMAGE_STUDIO_LIMITS.s3FieldLength) return false
  let parsed: URL
  try {
    parsed = new URL(value)
  } catch {
    return false
  }
  if (parsed.protocol !== 'https:' && parsed.protocol !== 'http:') return false
  if (!parsed.host || parsed.username || parsed.password) return false
  if (
    parsed.search ||
    parsed.hash ||
    value.includes('?') ||
    value.includes('#')
  ) {
    return false
  }
  return parsed.pathname === '/' || parsed.pathname === ''
}

export function isValidS3Region(value: string): boolean {
  return value === '' || S3_REGION_RE.test(value)
}

export function isValidS3Bucket(value: string): boolean {
  return value === '' || S3_BUCKET_RE.test(value)
}

export function isValidS3Prefix(value: string): boolean {
  return (
    value.length <= IMAGE_STUDIO_LIMITS.s3PrefixLength &&
    S3_PREFIX_RE.test(value) &&
    !value.includes('..')
  )
}

/** Access key id and secret: bounded, one line. */
export function isValidS3Credential(value: string): boolean {
  return (
    value.length <= IMAGE_STUDIO_LIMITS.s3FieldLength &&
    !value.includes('\r') &&
    !value.includes('\n') &&
    !value.includes('\0')
  )
}
