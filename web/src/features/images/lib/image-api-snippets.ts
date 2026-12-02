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
import { buildImageCurl } from './image-detail'

/**
 * The "Use the API" examples. They are built from the gateway address, a placeholder key and a
 * FIXED example prompt: the user's own prompt never goes in, so nothing private can be copied
 * into a shared snippet. `response_format` is never sent (the answer carries `b64_json` or a URL).
 */

export type ApiSnippetInput = {
  baseUrl: string
  apiKeyPlaceholder: string
  model: string
  size: string
  quality: string
  count: number
  prompt: string
}

export type ApiSnippetId = 'curl' | 'python' | 'node'

export type ApiSnippet = {
  id: ApiSnippetId
  label: string
  title: string
  display: string
}

const trimBase = (baseUrl: string): string =>
  baseUrl.replace(/\/+$/, '').replace(/\/v1$/, '')

const wholeCount = (n: number): number =>
  Math.max(1, Number.isFinite(n) ? Math.floor(n) : 1)

/** `size` and `quality` lines; an empty value is left out. */
function optionalArgs(
  input: ApiSnippetInput,
  indent: string,
  separator: string
): string[] {
  const lines: string[] = []
  if (input.size) {
    lines.push(`${indent}size${separator}${JSON.stringify(input.size)},`)
  }
  if (input.quality) {
    lines.push(`${indent}quality${separator}${JSON.stringify(input.quality)},`)
  }
  return lines
}

export function buildPythonSnippet(input: ApiSnippetInput): string {
  return [
    'import base64',
    'from openai import OpenAI',
    '',
    `client = OpenAI(base_url="${trimBase(input.baseUrl)}/v1", api_key="${input.apiKeyPlaceholder}")`,
    '',
    'result = client.images.generate(',
    `    model=${JSON.stringify(input.model)},`,
    `    prompt=${JSON.stringify(input.prompt)},`,
    `    n=${wholeCount(input.count)},`,
    ...optionalArgs(input, '    ', '='),
    ')',
    '',
    'for index, item in enumerate(result.data):',
    '    if item.b64_json:',
    '        with open(f"image-{index}.png", "wb") as file:',
    '            file.write(base64.b64decode(item.b64_json))',
    '    else:',
    '        print(item.url)',
  ].join('\n')
}

export function buildNodeSnippet(input: ApiSnippetInput): string {
  return [
    'import OpenAI from "openai"',
    'import { writeFileSync } from "node:fs"',
    '',
    `const client = new OpenAI({ baseURL: "${trimBase(input.baseUrl)}/v1", apiKey: "${input.apiKeyPlaceholder}" })`,
    '',
    'const result = await client.images.generate({',
    `  model: ${JSON.stringify(input.model)},`,
    `  prompt: ${JSON.stringify(input.prompt)},`,
    `  n: ${wholeCount(input.count)},`,
    ...optionalArgs(input, '  ', ': '),
    '})',
    '',
    'result.data.forEach((item, index) => {',
    '  if (item.b64_json) {',
    '    writeFileSync(`image-${index}.png`, Buffer.from(item.b64_json, "base64"))',
    '  } else {',
    '    console.log(item.url)',
    '  }',
    '})',
  ].join('\n')
}

/** curl, Python and Node examples for the same request. */
export function buildApiSnippets(input: ApiSnippetInput): ApiSnippet[] {
  return [
    {
      id: 'curl',
      label: 'curl',
      title: 'generate.sh',
      display: buildImageCurl(input),
    },
    {
      id: 'python',
      label: 'Python',
      title: 'generate.py',
      display: buildPythonSnippet(input),
    },
    {
      id: 'node',
      label: 'Node.js',
      title: 'generate.mjs',
      display: buildNodeSnippet(input),
    },
  ]
}
