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
import { SvgPreviewProvider } from './svgEditorProvider'
import { SvgGutterPreview, SvgHoverProvider } from './svgGutterPreview'
import { SUPPORTED_LANGUAGES } from './consts'
import {
  optimizeSvgDocument,
  optimizeSvgInline
} from './svgOptimizationService'
import { debounce, isSvgFile } from './utils'

export function activate(context: vscode.ExtensionContext) {
  const previewProvider = new SvgPreviewProvider(context.extensionUri)
  const gutterPreview = new SvgGutterPreview()

  const updateGutter = () => {
    const editor = vscode.window.activeTextEditor
    if (editor) {
      gutterPreview.updateDecorations(editor)
    }
  }

  const setSvgOpen = (isOpen: boolean) =>
    vscode.commands.executeCommand('setContext', 'betterSvg.hasSvgOpen', isOpen)

  const collapsePreview = () => {
    const config = vscode.workspace.getConfiguration('betterSvg')
    if (config.get<boolean>('autoCollapse', true)) {
      setSvgOpen(false)
      previewProvider.clearPreview()
    }
  }

  const updatePreview = () => {
    const document = vscode.window.activeTextEditor?.document
    if (!document || !isSvgFile(document.fileName)) {
      collapsePreview()
      return
    }

    setSvgOpen(true)

    const config = vscode.workspace.getConfiguration('betterSvg')
    if (
      config.get<boolean>('autoReveal', true) &&
      document.uri.scheme === 'file' &&
      previewProvider.isVisible
    ) {
      vscode.commands.executeCommand('betterSvg.preview.focus')
    }

    previewProvider.updatePreview(document)
  }

  const updateGutterSoon = debounce(updateGutter, 500)
  const updatePreviewContentSoon = debounce(() => {
    const document = vscode.window.activeTextEditor?.document
    if (document && isSvgFile(document.fileName)) {
      previewProvider.updatePreview(document)
    }
  }, 150)
  // Auto-reveal if an SVG is already open on activation, once everything is ready
  const updatePreviewOnStartup = debounce(updatePreview, 100)

  setSvgOpen(false)
  updateGutter()
  updatePreviewOnStartup()

  context.subscriptions.push(
    gutterPreview,
    updateGutterSoon,
    updatePreviewContentSoon,
    updatePreviewOnStartup,
    vscode.window.registerWebviewViewProvider(
      SvgPreviewProvider.viewType,
      previewProvider,
      { webviewOptions: { retainContextWhenHidden: true } }
    ),
    vscode.languages.registerHoverProvider(
      SUPPORTED_LANGUAGES.map((language) => ({ language, scheme: 'file' })),
      new SvgHoverProvider()
    ),
    vscode.window.onDidChangeActiveTextEditor(() => {
      updateGutter()
      updatePreview()
    }),
    vscode.window.onDidChangeActiveColorTheme(updateGutter),
    vscode.workspace.onDidChangeConfiguration((event) => {
      if (event.affectsConfiguration('betterSvg.showGutterPreview')) {
        updateGutter()
      }
    }),
    vscode.workspace.onDidChangeTextDocument(({ document }) => {
      if (document === vscode.window.activeTextEditor?.document) {
        updateGutterSoon()
        updatePreviewContentSoon()
      }
    }),
    // Changing the language of a document closes it and opens it again
    vscode.workspace.onDidOpenTextDocument((document) => {
      if (document === vscode.window.activeTextEditor?.document) {
        updateGutterSoon()
      }
    }),
    vscode.workspace.onDidCloseTextDocument((document) => {
      gutterPreview.clearDecorations(document)

      // Collapse the preview when the last SVG file is closed
      if (
        isSvgFile(document.fileName) &&
        !vscode.window.visibleTextEditors.some((editor) =>
          isSvgFile(editor.document.fileName)
        )
      ) {
        collapsePreview()
      }
    }),
    vscode.commands.registerCommand('betterSvg.optimize', optimizeFile),
    vscode.commands.registerCommand(
      'betterSvg.optimizeFromHover',
      optimizeFromHover
    )
  )
}

async function optimizeFile(uri?: unknown) {
  let document = vscode.window.activeTextEditor?.document

  // If URI is provided (e.g. from context menu or title button), open that document
  if (uri instanceof vscode.Uri) {
    try {
      document = await vscode.workspace.openTextDocument(uri)
      await vscode.window.showTextDocument(document)
    } catch (error) {
      vscode.window.showErrorMessage(`Failed to open document: ${error}`)
      return
    }
  }

  if (!document) {
    vscode.window.showErrorMessage('No active editor or file selected')
    return
  }

  if (!isSvgFile(document.fileName)) {
    vscode.window.showErrorMessage('Not an SVG file')
    return
  }

  await optimizeSvgDocument(document)
}

async function optimizeFromHover(args?: {
  uri?: unknown
  start?: unknown
  length?: unknown
}) {
  const { uri, start, length } = args ?? {}
  if (
    typeof uri !== 'string' ||
    typeof start !== 'number' ||
    typeof length !== 'number'
  ) {
    vscode.window.showErrorMessage('No SVG metadata provided')
    return
  }

  try {
    const document = await vscode.workspace.openTextDocument(
      vscode.Uri.parse(uri)
    )
    const range = new vscode.Range(
      document.positionAt(start),
      document.positionAt(start + length)
    )

    // The document may have changed since the hover was shown
    if (!/^<svg\b[\s\S]*<\/svg\s*>$/i.test(document.getText(range))) {
      vscode.window.showErrorMessage(
        'The SVG has changed. Hover over it again to optimize it'
      )
      return
    }

    await vscode.window.showTextDocument(document)
    await optimizeSvgInline(document, range)
  } catch (error) {
    vscode.window.showErrorMessage(`Failed to open document: ${error}`)
  }
}
