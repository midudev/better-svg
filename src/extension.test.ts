import { afterEach, beforeEach, describe, it, mock } from 'node:test'
import assert from 'node:assert'
import Module, { createRequire } from 'node:module'
import { createVscodeStub, type VscodeStub } from './vscodeStub'

// `vscode` only exists inside the editor
let stub: VscodeStub
const vscode = createVscodeStub().api
const moduleLoader = Module as unknown as {
  _load: (request: string, ...args: unknown[]) => unknown
}
const load = moduleLoader._load
moduleLoader._load = function (request, ...args) {
  return request === 'vscode' ? vscode : load.call(this, request, ...args)
}
const { activate } = createRequire(__filename)(
  './extension'
) as typeof import('./extension')

const ICON = '<svg viewBox="0 0 24 24"><path d="M0 0h24v24H0z"/></svg>'
const COLOR_ICON = ICON.replace('<svg', '<svg fill="currentColor"')

// Lets the promises of the extension settle (timers are mocked)
const flush = () => new Promise((resolve) => setImmediate(resolve))

describe('extension', () => {
  const context = { extensionUri: '', subscriptions: [] as any[] }

  beforeEach(() => {
    mock.timers.enable({ apis: ['setTimeout'] })
    stub = createVscodeStub()
    Object.assign(vscode, stub.api)
    context.extensionUri = stub.api.Uri.parse('file:///extension')
    context.subscriptions = []
    activate(context as any)
  })

  afterEach(() => {
    context.subscriptions.forEach((subscription) => subscription.dispose())
    mock.timers.reset()
  })

  it('reuses gutter icons while typing and disposes the unused ones', () => {
    const document = stub.open('/a.html', `${ICON}\n${ICON}`)
    assert.strictEqual(stub.decorations.length, 1)

    stub.edit(document, `text ${ICON}`)
    mock.timers.tick(500)
    assert.strictEqual(stub.decorations.length, 1)
    assert.strictEqual(stub.activeDecorations(), 1)

    stub.edit(document, 'no icons')
    mock.timers.tick(500)
    assert.strictEqual(stub.activeDecorations(), 0)
  })

  it('only shows gutter icons in supported languages, like hovers', () => {
    stub.open('/a.txt', ICON, { languageId: 'plaintext' })
    assert.strictEqual(stub.activeDecorations(), 0)

    stub.open('/a.md', ICON, { languageId: 'markdown' })
    assert.strictEqual(stub.activeDecorations(), 0)

    stub.open('/a.vue', ICON, { languageId: 'vue' })
    assert.strictEqual(stub.activeDecorations(), 1)
  })

  it('updates the gutter icons of every visible editor, not only the active one', () => {
    const first = stub.open('/a.html', COLOR_ICON)
    stub.open('/b.html', ICON, { beside: true })
    assert.strictEqual(stub.activeDecorations(), 2)

    // Edited while another editor is active
    stub.edit(first, ICON.replace('24', '32'))
    mock.timers.tick(500)
    assert.strictEqual(stub.decorations.length, 3)
    assert.strictEqual(stub.activeDecorations(), 2)

    // The icons of both editors use currentColor, which depends on the theme
    stub.edit(first, COLOR_ICON)
    mock.timers.tick(500)
    stub.changeTheme(1)
    assert.strictEqual(stub.activeDecorations(), 2)
    assert.strictEqual(stub.decorations.length, 5)
  })

  it('releases the gutter icons of closed documents', () => {
    const document = stub.open('/a.html', ICON)
    stub.close(document)
    assert.strictEqual(stub.activeDecorations(), 0)
  })

  it('releases everything when the extension is deactivated', () => {
    const document = stub.open('/a.html', ICON)
    stub.edit(document, ICON.replace('24', '32'))
    context.subscriptions.forEach((subscription) => subscription.dispose())
    mock.timers.tick(1000)

    assert.strictEqual(stub.activeDecorations(), 0)
    assert.strictEqual(stub.listenerCount(), 0)
  })

  it('sends the SVG when the webview is ready, and stops once it is disposed', async () => {
    const document = stub.open('/a.svg', ICON)
    const view = stub.resolveWebviewView()
    assert.ok(!view.webview.html.includes(ICON))

    await view.receive({ type: 'ready' })
    assert.deepStrictEqual(view.messages.at(-1), {
      type: 'update',
      uri: document.uri.toString(),
      content: ICON
    })

    view.dispose()
    stub.edit(document, '<svg></svg>')
    mock.timers.tick(150)
    assert.strictEqual(view.messages.at(-1).content, ICON)
  })

  it('does not send SVGs to a hidden preview, which asks for them once shown', async () => {
    stub.settings.autoReveal = false
    const view = stub.resolveWebviewView()
    view.hide()
    const document = stub.open('/a.svg', ICON)
    stub.edit(document, COLOR_ICON)
    mock.timers.tick(150)
    assert.deepStrictEqual(view.messages, [])

    view.show()
    await view.receive({ type: 'ready' })
    assert.deepStrictEqual(view.messages, [
      { type: 'update', uri: document.uri.toString(), content: COLOR_ICON }
    ])
  })

  it('renders the preview again when the default color changes', () => {
    const view = stub.resolveWebviewView()
    stub.changeSetting('defaultColor', '#00ff00')
    assert.match(view.webview.html, /value="#00ff00"/)
  })

  it('does not let the webview overwrite the document', async () => {
    const document = stub.open('/a.svg', ICON)
    const view = stub.resolveWebviewView()
    await view.receive({ type: 'update', content: 'hacked' })
    assert.strictEqual(document.getText(), ICON)
  })

  it('optimizes the SVG of a hover', async () => {
    const source =
      '<svg viewBox="0 0 24 24"><!-- a --><path d="M0 0h24v24H0z"/></svg>'
    const document = stub.open('/a.html', `<p>${source}</p>`)
    const hover = stub.hover(document, 10)

    assert.deepStrictEqual(hover.contents.isTrusted, {
      enabledCommands: ['betterSvg.optimizeFromHover']
    })

    const [, args] = hover.contents.value.match(/optimizeFromHover\?([^)]+)/)
    await stub.run(
      'betterSvg.optimizeFromHover',
      JSON.parse(decodeURIComponent(args))
    )
    assert.strictEqual(document.getText(), `<p>${ICON}</p>`)
  })

  it('shows hovers in any scheme, but only offers to optimize editable documents', () => {
    const unsaved = stub.open('/Untitled-1', `<p>${ICON}</p>`, {
      scheme: 'untitled'
    })
    assert.match(stub.hover(unsaved, 10).contents.value, /Optimize SVG/)

    const original = stub.open('/a.html', `<p>${ICON}</p>`, { scheme: 'git' })
    const { value } = stub.hover(original, 10).contents
    assert.match(value, /SVG Preview/)
    assert.doesNotMatch(value, /Optimize SVG/)
  })

  it('reveals the preview without taking the focus from the editor', async () => {
    // Until the view is shown for the first time, only its command opens it
    stub.open('/a.svg', ICON)
    await flush()
    assert.deepStrictEqual(
      stub.executedCommands.filter((id) => id !== 'setContext'),
      ['betterSvg.preview.focus', 'workbench.action.focusActiveEditorGroup']
    )

    const view = stub.resolveWebviewView()
    view.hide()
    stub.open('/b.svg', ICON)
    await flush()
    assert.deepStrictEqual(view.shown, [true])

    // Already visible
    stub.open('/c.svg', ICON)
    await flush()
    assert.deepStrictEqual(view.shown, [true])
  })

  it('does not reveal the preview when diffing an SVG', async () => {
    const view = stub.resolveWebviewView()
    view.hide()
    stub.api.window.tabGroups.activeTabGroup.activeTab = {
      input: new stub.api.TabInputTextDiff()
    }
    stub.open('/a.svg', ICON)
    await flush()
    assert.deepStrictEqual(view.shown, [])
  })

  it('does not touch the document if it changed after showing the hover', async () => {
    const document = stub.open('/a.html', `new text ${ICON}`)
    await stub.run('betterSvg.optimizeFromHover', {
      uri: document.uri.toString(),
      start: 0,
      length: ICON.length
    })
    assert.strictEqual(document.getText(), `new text ${ICON}`)
    assert.match(stub.errors.at(-1) ?? '', /has changed/)
  })

  it('does not print the data URI of SVGs too large for a hover', () => {
    const path = '<path d="M0 0h24v24H0z"/>'.repeat(4000)
    const document = stub.open('/a.html', `<svg>${path}</svg>`)
    const { value } = stub.hover(document, 10).contents
    assert.ok(value.includes('too large'))
    assert.ok(value.length < 1000)
  })
})
