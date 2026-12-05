/**
 * Copyright 2025 Miguel Ángel Durán
 *
 * Licensed under the Apache License, Version 2.0 (the "License");
 * you may not use this file except in compliance with the License.
 * You may obtain a copy of the License at
 *
 *     https://www.apache.org/licenses/LICENSE-2.0
 *
 * Unless required by applicable law or agreed to in writing, software
 * distributed under the License is distributed on an "AS IS" BASIS,
 * WITHOUT WARRANTIES OR CONDITIONS OF ANY KIND, either express or implied.
 * See the License for the specific language governing permissions and
 * limitations under the License.
 */

import { randomBytes } from 'node:crypto'

const FALLBACK_COLOR = '#ffffff'

export interface WebviewHtmlValues {
  cspSource: string
  scriptUri: string
  stylesUri: string
  defaultColor: string
}

/**
 * Fills the webview template. The SVG itself is never part of the HTML: it is
 * untrusted, so the webview receives it as a message and sanitizes it.
 */
export function renderWebviewHtml(
  template: string,
  values: WebviewHtmlValues
): string {
  const replacements = new Map(
    Object.entries({
      ...values,
      defaultColor: normalizeHexColor(values.defaultColor),
      nonce: randomBytes(16).toString('base64')
    })
  )

  return template.replace(
    /{{(\w+)}}/g,
    (match, name) => replacements.get(name) ?? match
  )
}

/**
 * Workspace settings are not guaranteed to follow the schema in package.json,
 * and `<input type="color">` only accepts the #rrggbb format.
 */
export function normalizeHexColor(color: unknown): string {
  if (typeof color !== 'string') {
    return FALLBACK_COLOR
  }
  if (/^#[a-f\d]{3}$/i.test(color)) {
    return color.replace(/[a-f\d]/gi, '$&$&')
  }
  return /^#[a-f\d]{6}$/i.test(color) ? color : FALLBACK_COLOR
}
