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
import {
  CANVAS_ID_RE,
  IMAGE_ID_RE,
  JOB_ID_RE,
  TEMPLATE_REF_RE,
} from '../constants'

export const isImageId = (id: unknown): id is string =>
  typeof id === 'string' && IMAGE_ID_RE.test(id)

export const isTemplateRef = (id: unknown): id is string =>
  typeof id === 'string' && TEMPLATE_REF_RE.test(id)

/** A user image (`img_…`) or a showcase template (`tpl_{n}`). */
export const isImageRef = (id: unknown): id is string =>
  isImageId(id) || isTemplateRef(id)

export const isJobId = (id: unknown): id is string =>
  typeof id === 'string' && JOB_ID_RE.test(id)

export const isCanvasId = (id: unknown): id is string =>
  typeof id === 'string' && CANVAS_ID_RE.test(id)
