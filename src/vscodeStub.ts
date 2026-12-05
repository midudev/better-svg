/**
 * Minimal in-memory version of the `vscode` API for the unit tests.
 * Positions are plain offsets.
 */
export function createVscodeStub() {
  const listeners = new Map<string, Set<(event: any) => unknown>>()
  const commands = new Map<string, (...args: any[]) => unknown>()
  const documents = new Map<string, any>()
  const decorations: { disposed: boolean; dispose: () => void }[] = []
  const errors: string[] = []
  let webviewProvider: any
  let hoverProvider: any

  const event = (name: string) => (listener: (event: any) => unknown) => {
    const group = listeners.get(name) ?? new Set()
    listeners.set(name, group.add(listener))
    return { dispose: () => group.delete(listener) }
  }
  const emit = (name: string, value?: unknown) =>
    Promise.all([...(listeners.get(name) ?? [])].map((fn) => fn(value)))

  class Uri {
    constructor(readonly path: string) {}
    readonly scheme = 'file'
    static parse = (value: string) => new Uri(value.replace('file://', ''))
    static joinPath = (uri: Uri, ...parts: string[]) =>
      new Uri([uri.path, ...parts].join('/'))
    toString = () => `file://${this.path}`
    // The tests read the sources of the webview instead of dist
    get fsPath() {
      return `${__dirname}${this.path.replace('/extension/dist', '')}`
    }
  }
  class Range {
    constructor(
      readonly start: number,
      readonly end: number
    ) {}
  }
  class MarkdownString {
    value = ''
    isTrusted: unknown
    appendMarkdown = (text: string) => (this.value += text)
  }
  class Hover {
    constructor(readonly contents: MarkdownString) {}
  }
  class WorkspaceEdit {
    edits: [Uri, Range, string][] = []
    replace = (...edit: [Uri, Range, string]) => this.edits.push(edit)
  }

  const window = {
    activeTextEditor: undefined as any,
    visibleTextEditors: [] as any[],
    activeColorTheme: { kind: 2 },
    onDidChangeActiveTextEditor: event('editor'),
    onDidChangeActiveColorTheme: event('theme'),
    createTextEditorDecorationType: () => {
      const decoration = {
        disposed: false,
        dispose: () => {
          decoration.disposed = true
        }
      }
      decorations.push(decoration)
      return decoration
    },
    registerWebviewViewProvider: (_id: string, provider: unknown) => {
      webviewProvider = provider
      return { dispose() {} }
    },
    showTextDocument: async () => {},
    showInformationMessage: () => {},
    showErrorMessage: (message: string) => errors.push(message)
  }

  const api: any = {
    Uri,
    Range,
    MarkdownString,
    Hover,
    WorkspaceEdit,
    ColorThemeKind: { Dark: 2, HighContrast: 3 },
    window,
    languages: {
      registerHoverProvider: (_selector: unknown, provider: unknown) => {
        hoverProvider = provider
        return { dispose() {} }
      }
    },
    commands: {
      executeCommand: async () => {},
      registerCommand: (id: string, handler: () => unknown) => {
        commands.set(id, handler)
        return { dispose: () => commands.delete(id) }
      }
    },
    workspace: {
      getConfiguration: () => ({
        get: (_key: string, defaultValue: unknown) => defaultValue
      }),
      onDidChangeConfiguration: event('configuration'),
      onDidChangeTextDocument: event('change'),
      onDidOpenTextDocument: event('open'),
      onDidCloseTextDocument: event('close'),
      openTextDocument: async (uri: Uri) => documents.get(uri.toString()),
      applyEdit: async ({ edits }: WorkspaceEdit) => {
        for (const [uri, { start, end }, text] of edits) {
          const document = documents.get(uri.toString())
          const current = document.getText()
          document.text = current.slice(0, start) + text + current.slice(end)
        }
        return true
      }
    }
  }

  return {
    api,
    decorations,
    errors,
    activeDecorations: () => decorations.filter((d) => !d.disposed).length,
    listenerCount: () =>
      [...listeners.values()].reduce((total, group) => total + group.size, 0),
    run: async (id: string, ...args: unknown[]) => commands.get(id)?.(...args),
    hover: (document: any, offset: number) =>
      hoverProvider.provideHover(document, offset),
    open(path: string, text: string) {
      const document = {
        text,
        uri: new Uri(path),
        fileName: path,
        languageId: 'html',
        getText: (range?: Range) =>
          range ? document.text.slice(range.start, range.end) : document.text,
        positionAt: (offset: number) => offset,
        offsetAt: (offset: number) => offset
      }
      documents.set(document.uri.toString(), document)
      window.activeTextEditor = { document, setDecorations() {} }
      window.visibleTextEditors = [window.activeTextEditor]
      emit('editor', window.activeTextEditor)
      return document
    },
    edit(document: any, text: string) {
      document.text = text
      emit('change', { document })
    },
    close(document: any) {
      window.activeTextEditor = undefined
      window.visibleTextEditors = []
      emit('close', document)
    },
    resolveWebviewView() {
      const messages: any[] = []
      const view = {
        visible: true,
        webview: {
          html: '',
          options: {},
          cspSource: 'https://csp.test',
          asWebviewUri: (uri: Uri) => uri,
          onDidReceiveMessage: event('message'),
          postMessage: (message: unknown) => messages.push(message)
        },
        onDidDispose: event('dispose')
      }
      webviewProvider.resolveWebviewView(view)
      return {
        webview: view.webview,
        messages,
        receive: (message: unknown) => emit('message', message),
        dispose: () => emit('dispose')
      }
    }
  }
}

export type VscodeStub = ReturnType<typeof createVscodeStub>
