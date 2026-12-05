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

/** Defaults of the `betterSvg` settings, which a test compares with package.json */
export const SETTING_DEFAULTS = {
  autoReveal: true,
  autoCollapse: true,
  defaultColor: '#ffffff',
  removeClasses: true,
  removeComments: true,
  removeDoctype: true,
  cleanupIds: false,
  floatPrecision: 3,
  multipass: true,
  enableHover: true,
  showGutterPreview: true
}

export type Settings = typeof SETTING_DEFAULTS

const JSX_LANGUAGES = new Set(['javascriptreact', 'typescriptreact'])

/** JSX uses camelCase attributes, like `strokeWidth`, and `className` */
export function isJsxLanguage(languageId: string): boolean {
  return JSX_LANGUAGES.has(languageId)
}

/** Languages with gutter icons and hovers (and that activate the extension) */
export const SUPPORTED_LANGUAGES = [
  'astro',
  'blade',
  'django-html',
  'ejs',
  'erb',
  'html',
  'javascript',
  'javascriptreact',
  'php',
  'svelte',
  'svg',
  'typescript',
  'typescriptreact',
  'vue',
  'xml',
  'liquid'
]

const SUPPORTED_LANGUAGE_IDS = new Set(SUPPORTED_LANGUAGES)

export function isSupportedLanguage(languageId: string): boolean {
  return SUPPORTED_LANGUAGE_IDS.has(languageId)
}
