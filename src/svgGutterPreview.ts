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
import {
  collectSvgPreviewCandidates,
  findSvgPreviewAtOffset,
  svgToDataUri,
  type SvgPreviewOptions
} from './svgPreview.ts'
import { isJsxLanguage, isSupportedLanguage } from './consts.ts'
import { formatBytes } from './utils.ts'

// VS Code truncates longer hovers, which would print the raw data URI.
const MAX_HOVER_IMAGE_LENGTH = 90_000

interface HoverCommandArgs {
  uri: string
  start: number
  length: number
}

function getPreviewOptions(
  languageId: string,
  minSize: number
): SvgPreviewOptions {
  const isDarkTheme =
    vscode.window.activeColorTheme.kind === vscode.ColorThemeKind.Dark ||
    vscode.window.activeColorTheme.kind === vscode.ColorThemeKind.HighContrast

  return {
    useCamelCase: isJsxLanguage(languageId),
    contrastColor: isDarkTheme ? '#ffffff' : '#000000',
    minSize
  }
}

export class SvgHoverProvider implements vscode.HoverProvider {
  public provideHover(
    document: vscode.TextDocument,
    position: vscode.Position
  ): vscode.Hover | null {
    // Check if hover is enabled in settings
    const config = vscode.workspace.getConfiguration('betterSvg')
    if (!config.get<boolean>('enableHover', true)) {
      return null
    }

    const candidate = findSvgPreviewAtOffset(
      document.getText(),
      document.offsetAt(position),
      getPreviewOptions(document.languageId, 128)
    )
    if (!candidate) {
      return null
    }

    const { kind, source, previewSvg, startIndex, length } = candidate
    const dataUri = svgToDataUri(previewSvg)
    const markdown = new vscode.MarkdownString()
    markdown.isTrusted = { enabledCommands: ['betterSvg.optimizeFromHover'] }
    markdown.appendMarkdown(
      dataUri.length > MAX_HOVER_IMAGE_LENGTH
        ? 'SVG too large to preview\n\n'
        : `![SVG Preview](${dataUri})\n\n`
    )
    markdown.appendMarkdown(
      `**Size:** ${formatBytes(Buffer.byteLength(source, 'utf8'))}\n\n`
    )

    // Read-only documents, like the original side of a diff, can't be edited
    const canEdit =
      vscode.workspace.fs.isWritableFileSystem(document.uri.scheme) !== false
    if (kind === 'svg' && canEdit) {
      const args: HoverCommandArgs = {
        uri: document.uri.toString(),
        start: startIndex,
        length
      }
      markdown.appendMarkdown(
        `[⚡ Optimize SVG](command:betterSvg.optimizeFromHover?${encodeURIComponent(JSON.stringify(args))})`
      )
    }

    return new vscode.Hover(
      markdown,
      new vscode.Range(
        document.positionAt(startIndex),
        document.positionAt(startIndex + length)
      )
    )
  }
}

type IconDecorations = Map<string, vscode.TextEditorDecorationType>

export class SvgGutterPreview implements vscode.Disposable {
  /** Decorations of each document, by icon */
  private readonly decorations = new Map<string, IconDecorations>()

  public updateDecorations(editor: vscode.TextEditor) {
    const uri = editor.document.uri.toString()
    const unused: IconDecorations = this.decorations.get(uri) ?? new Map()
    const current: IconDecorations = new Map()

    for (const [icon, ranges] of this.getIconRanges(editor)) {
      // Reuse the decoration when the icon didn't change: creating them is
      // expensive and makes the gutter flicker while typing.
      const decoration =
        unused.get(icon) ??
        vscode.window.createTextEditorDecorationType({
          gutterIconPath: vscode.Uri.parse(icon),
          gutterIconSize: 'contain'
        })

      unused.delete(icon)
      current.set(icon, decoration)
      editor.setDecorations(decoration, ranges)
    }

    unused.forEach((decoration) => decoration.dispose())
    if (current.size > 0) {
      this.decorations.set(uri, current)
    } else {
      this.decorations.delete(uri)
    }
  }

  public clearDecorations(document: vscode.TextDocument) {
    const uri = document.uri.toString()
    this.decorations.get(uri)?.forEach((decoration) => decoration.dispose())
    this.decorations.delete(uri)
  }

  public dispose() {
    this.decorations.forEach((icons) =>
      icons.forEach((decoration) => decoration.dispose())
    )
    this.decorations.clear()
  }

  private getIconRanges({
    document
  }: vscode.TextEditor): Map<string, vscode.Range[]> {
    const ranges = new Map<string, vscode.Range[]>()

    // Like hovers, only for supported languages. Without ranges, the icons
    // of a document whose language changed are removed.
    const config = vscode.workspace.getConfiguration('betterSvg')
    if (
      !config.get<boolean>('showGutterPreview', true) ||
      !isSupportedLanguage(document.languageId)
    ) {
      return ranges
    }

    const candidates = collectSvgPreviewCandidates(
      document.getText(),
      getPreviewOptions(document.languageId, 16)
    )
    for (const { previewSvg, startIndex } of candidates) {
      const icon = svgToDataUri(previewSvg)
      const start = document.positionAt(startIndex)
      // Use a zero-length range at the start of the SVG to ensure only one gutter icon is shown
      const range = new vscode.Range(start, start)
      const iconRanges = ranges.get(icon)
      if (iconRanges) {
        iconRanges.push(range)
      } else {
        ranges.set(icon, [range])
      }
    }

    return ranges
  }
}
