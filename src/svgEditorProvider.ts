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
import * as fs from 'fs'
import { optimizeSvgDocument } from './svgOptimizationService.ts'
import { isSvgFile } from './utils.ts'
import { renderWebviewHtml } from './webviewHtml.ts'

export class SvgPreviewProvider implements vscode.WebviewViewProvider {
  public static readonly viewType = 'betterSvg.preview'
  private view: vscode.WebviewView | undefined
  private currentUri: vscode.Uri | undefined
  private readonly webviewRoot: vscode.Uri

  constructor(extensionUri: vscode.Uri) {
    this.webviewRoot = vscode.Uri.joinPath(extensionUri, 'dist', 'webview')
  }

  /** Shows the view, without taking the focus from the editor */
  public async reveal() {
    if (this.view) {
      if (!this.view.visible) {
        this.view.show(true)
      }
      return
    }

    // Until it is shown for the first time, only its focus command opens it
    await vscode.commands.executeCommand(`${SvgPreviewProvider.viewType}.focus`)
    await vscode.commands.executeCommand(
      'workbench.action.focusActiveEditorGroup'
    )
  }

  public resolveWebviewView(webviewView: vscode.WebviewView): void {
    const { webview } = webviewView
    this.view = webviewView

    const document = vscode.window.activeTextEditor?.document
    if (document && isSvgFile(document.fileName)) {
      this.currentUri = document.uri
    }

    const messageListener = webview.onDidReceiveMessage((message) =>
      this.handleMessage(message)
    )
    webviewView.onDidDispose(() => {
      messageListener.dispose()
      if (this.view === webviewView) {
        this.view = undefined
      }
    })

    webview.options = {
      enableScripts: true,
      localResourceRoots: [this.webviewRoot]
    }
    webview.html = this.getHtml(webview)
  }

  /** Renders the view again, to apply a new default color */
  public refresh() {
    if (this.view) {
      this.view.webview.html = this.getHtml(this.view.webview)
    }
  }

  public updatePreview(document: vscode.TextDocument) {
    this.currentUri = document.uri
    // A hidden webview is discarded: it asks for the SVG once it is shown
    if (!this.view?.visible) {
      return
    }
    this.view.webview.postMessage({
      type: 'update',
      uri: document.uri.toString(),
      content: document.getText()
    })
  }

  public clearPreview() {
    this.currentUri = undefined
    if (this.view?.visible) {
      this.view.webview.postMessage({ type: 'clear' })
    }
  }

  private async handleMessage(message: { type?: string } | undefined) {
    const uri = this.currentUri
    if (!uri) {
      return
    }

    try {
      const document = await vscode.workspace.openTextDocument(uri)
      if (message?.type === 'ready' && uri === this.currentUri) {
        this.updatePreview(document)
      } else if (message?.type === 'optimize') {
        await optimizeSvgDocument(document)
      }
    } catch (error) {
      vscode.window.showErrorMessage(`Failed to open SVG: ${error}`)
    }
  }

  private getHtml(webview: vscode.Webview): string {
    const getUri = (file: string) => vscode.Uri.joinPath(this.webviewRoot, file)

    return renderWebviewHtml(
      fs.readFileSync(getUri('index.html').fsPath, 'utf8'),
      {
        cspSource: webview.cspSource,
        scriptUri: webview.asWebviewUri(getUri('main.js')).toString(),
        stylesUri: webview.asWebviewUri(getUri('styles.css')).toString(),
        defaultColor: vscode.workspace
          .getConfiguration('betterSvg')
          .get<string>('defaultColor', '#ffffff')
      }
    )
  }
}
