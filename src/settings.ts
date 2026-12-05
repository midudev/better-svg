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

import * as vscode from 'vscode'
import { SETTING_DEFAULTS, type Settings } from './consts.ts'

/** Typed value of a `betterSvg.*` setting */
export function getSetting<Key extends keyof Settings>(
  key: Key
): Settings[Key] {
  return vscode.workspace
    .getConfiguration('betterSvg')
    .get(key, SETTING_DEFAULTS[key])
}
