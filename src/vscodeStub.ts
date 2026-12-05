/**
 * Minimal in-memory version of the `vscode` API for the unit tests.
 * Positions are plain offsets.
 */

// The tests resolve the `vscode` module to this file: useVscodeStub() points
// its exports, which are live bindings, to the API of each test.
export let Uri: any, Range: any, MarkdownString: any, Hover: any
export let WorkspaceEdit: any, TabInputTextDiff: any, ColorThemeKind: any
export let window: any, languages: any, commands: any, workspace: any

export function useVscodeStub(api: any) {
  ;({
    Uri,
    Range,
    MarkdownString,
    Hover,
    WorkspaceEdit,
    TabInputTextDiff,
    ColorThemeKind,
    window,
    languages,
    commands,
    workspace
  } = api)
}

export function createVscodeStub() {
  const listeners = new Map<string, Set<(event: any) => unknown>>()
  const commands = new Map<string, (...args: any[]) => unknown>()
  const documents = new Map<string, any>()
  const decorations: { disposed: boolean; dispose: () => void }[] = []
  const errors: string[] = []
  const executedCommands: string[] = []
  /** Values of the `betterSvg` settings, by key */
  const settings: Record<string, unknown> = {}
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
    readonly path: string
    readonly scheme: string
    constructor(path: string, scheme = 'file') {
      this.path = path
      this.scheme = scheme
    }
    static parse = (value: string) => {
      const [, scheme = 'file', path = value] =
        value.match(/^([\w-]+):\/\/(.*)$/) ?? []
      return new Uri(path, scheme)
    }
    static joinPath = (uri: Uri, ...parts: string[]) =>
      new Uri([uri.path, ...parts].join('/'), uri.scheme)
    toString = () => `${this.scheme}://${this.path}`
    // The tests read the sources of the webview instead of dist
    get fsPath() {
      return `${import.meta.dirname}${this.path.replace('/extension/dist', '')}`
    }
  }
  class Range {
    readonly start: number
    readonly end: number
    constructor(start: number, end: number) {
      this.start = start
      this.end = end
    }
  }
  class MarkdownString {
    value = ''
    isTrusted: unknown
    appendMarkdown = (text: string) => (this.value += text)
  }
  class Hover {
    readonly contents: MarkdownString
    constructor(contents: MarkdownString) {
      this.contents = contents
    }
  }
  class WorkspaceEdit {
    edits: [Uri, Range, string][] = []
    replace = (...edit: [Uri, Range, string]) => this.edits.push(edit)
  }
  class TabInputTextDiff {}

  const window = {
    activeTextEditor: undefined as any,
    visibleTextEditors: [] as any[],
    activeColorTheme: { kind: 2 },
    tabGroups: { activeTabGroup: { activeTab: undefined as any } },
    onDidChangeActiveTextEditor: event('editor'),
    onDidChangeVisibleTextEditors: event('visible'),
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
    TabInputTextDiff,
    ColorThemeKind: { Dark: 2, HighContrast: 3 },
    window,
    languages: {
      registerHoverProvider: (_selector: unknown, provider: unknown) => {
        hoverProvider = provider
        return { dispose() {} }
      }
    },
    commands: {
      executeCommand: async (id: string) => {
        executedCommands.push(id)
      },
      registerCommand: (id: string, handler: () => unknown) => {
        commands.set(id, handler)
        return { dispose: () => commands.delete(id) }
      }
    },
    workspace: {
      getConfiguration: () => ({
        get: (key: string, defaultValue: unknown) =>
          key in settings ? settings[key] : defaultValue
      }),
      onDidChangeConfiguration: event('configuration'),
      onDidChangeTextDocument: event('change'),
      onDidOpenTextDocument: event('open'),
      onDidCloseTextDocument: event('close'),
      fs: {
        // Like VS Code: unknown for schemes without a file system
        isWritableFileSystem: (scheme: string) =>
          scheme === 'file' ? true : scheme === 'git' ? false : undefined
      },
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
    executedCommands,
    settings,
    activeDecorations: () => decorations.filter((d) => !d.disposed).length,
    listenerCount: () =>
      [...listeners.values()].reduce((total, group) => total + group.size, 0),
    run: async (id: string, ...args: unknown[]) => commands.get(id)?.(...args),
    hover: (document: any, offset: number) =>
      hoverProvider.provideHover(document, offset),
    /** Opens the document in the active editor, or `beside` the visible ones */
    open(
      path: string,
      text: string,
      { languageId = 'html', scheme = 'file', beside = false } = {}
    ) {
      const document = {
        text,
        uri: new Uri(path, scheme),
        fileName: path,
        languageId,
        getText: (range?: Range) =>
          range ? document.text.slice(range.start, range.end) : document.text,
        positionAt: (offset: number) => offset,
        offsetAt: (offset: number) => offset
      }
      documents.set(document.uri.toString(), document)
      window.activeTextEditor = { document, setDecorations() {} }
      window.visibleTextEditors = beside
        ? [...window.visibleTextEditors, window.activeTextEditor]
        : [window.activeTextEditor]
      emit('visible', window.visibleTextEditors)
      emit('editor', window.activeTextEditor)
      return document
    },
    changeSetting(key: string, value: unknown) {
      settings[key] = value
      emit('configuration', {
        affectsConfiguration: (section: string) =>
          section === `betterSvg.${key}`
      })
    },
    changeTheme(kind: number) {
      window.activeColorTheme = { kind }
      emit('theme')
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
      const shown: boolean[] = []
      const view = {
        visible: true,
        show: (preserveFocus: boolean) => {
          shown.push(preserveFocus)
          view.visible = true
        },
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
        shown,
        hide: () => {
          view.visible = false
        },
        show: () => {
          view.visible = true
        },
        receive: (message: unknown) => emit('message', message),
        dispose: () => emit('dispose')
      }
    }
  }
}

export type VscodeStub = ReturnType<typeof createVscodeStub>
