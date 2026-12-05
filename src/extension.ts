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
import { SvgPreviewProvider } from './svgEditorProvider.ts'
import { SvgGutterPreview, SvgHoverProvider } from './svgGutterPreview.ts'
import { SUPPORTED_LANGUAGES } from './consts.ts'
import {
  optimizeSvgDocument,
  optimizeSvgInline
} from './svgOptimizationService.ts'
import { debounce, isSvgFile } from './utils.ts'

export function activate(context: vscode.ExtensionContext) {
  const previewProvider = new SvgPreviewProvider(context.extensionUri)
  const gutterPreview = new SvgGutterPreview()

  // Every visible editor has gutter icons, not only the active one
  const updateGutters = (
    shouldUpdate: (document: vscode.TextDocument) => boolean = () => true
  ) => {
    for (const editor of vscode.window.visibleTextEditors) {
      if (shouldUpdate(editor.document)) {
        gutterPreview.updateDecorations(editor)
      }
    }
  }

  // Only the documents edited since the last update are converted again
  const changedDocuments = new Set<vscode.TextDocument>()
  const updateChangedGutters = debounce(() => {
    updateGutters((document) => changedDocuments.has(document))
    changedDocuments.clear()
  }, 500)
  const updateGutterSoon = (document: vscode.TextDocument) => {
    if (
      vscode.window.visibleTextEditors.some(
        (editor) => editor.document === document
      )
    ) {
      changedDocuments.add(document)
      updateChangedGutters()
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

    // The view only exists once its `when` clause (hasSvgOpen) holds
    setSvgOpen(true).then(() => {
      if (shouldRevealPreview(document)) {
        previewProvider.reveal()
      }
    })

    previewProvider.updatePreview(document)
  }

  const updatePreviewContentSoon = debounce(() => {
    const document = vscode.window.activeTextEditor?.document
    if (document && isSvgFile(document.fileName)) {
      previewProvider.updatePreview(document)
    }
  }, 150)
  // Auto-reveal if an SVG is already open on activation, once everything is ready
  const updatePreviewOnStartup = debounce(updatePreview, 100)

  setSvgOpen(false)
  updateGutters()
  updatePreviewOnStartup()

  context.subscriptions.push(
    gutterPreview,
    updateChangedGutters,
    updatePreviewContentSoon,
    updatePreviewOnStartup,
    // The webview keeps its state with setState(), so it can be discarded
    // while it is hidden instead of using retainContextWhenHidden
    vscode.window.registerWebviewViewProvider(
      SvgPreviewProvider.viewType,
      previewProvider
    ),
    // Any scheme, like the gutter icons: unsaved files, diffs...
    vscode.languages.registerHoverProvider(
      SUPPORTED_LANGUAGES.map((language) => ({ language })),
      new SvgHoverProvider()
    ),
    vscode.window.onDidChangeActiveTextEditor(updatePreview),
    // Editors lose their decorations when they are hidden
    vscode.window.onDidChangeVisibleTextEditors(() => updateGutters()),
    vscode.window.onDidChangeActiveColorTheme(() => updateGutters()),
    vscode.workspace.onDidChangeConfiguration((event) => {
      if (event.affectsConfiguration('betterSvg.showGutterPreview')) {
        updateGutters()
      }
      if (event.affectsConfiguration('betterSvg.defaultColor')) {
        previewProvider.refresh()
      }
    }),
    vscode.workspace.onDidChangeTextDocument(({ document }) => {
      updateGutterSoon(document)
      if (document === vscode.window.activeTextEditor?.document) {
        updatePreviewContentSoon()
      }
    }),
    // Changing the language of a document closes it and opens it again
    vscode.workspace.onDidOpenTextDocument(updateGutterSoon),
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

/**
 * Auto reveal is for opening SVG files, not for diffs: reviewing changes from
 * Source Control shouldn't switch the sidebar to the Explorer.
 */
function shouldRevealPreview(document: vscode.TextDocument): boolean {
  const activeTab = vscode.window.tabGroups.activeTabGroup.activeTab
  return (
    vscode.workspace
      .getConfiguration('betterSvg')
      .get<boolean>('autoReveal', true) &&
    document.uri.scheme === 'file' &&
    document === vscode.window.activeTextEditor?.document &&
    !(activeTab?.input instanceof vscode.TabInputTextDiff)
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
