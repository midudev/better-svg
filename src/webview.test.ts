import { describe, it } from 'node:test'
import assert from 'node:assert'
import { readFileSync } from 'node:fs'
import { JSDOM } from 'jsdom'
import { normalizeHexColor, renderWebviewHtml } from './webviewHtml.ts'

const readWebviewFile = (name: string) =>
  readFileSync(new URL(`./webview/${name}`, import.meta.url), 'utf8')

const render = (defaultColor = '#ff0000') =>
  renderWebviewHtml(readWebviewFile('index.html'), {
    cspSource: 'https://csp.test',
    scriptUri: 'https://csp.test/main.js',
    stylesUri: 'https://csp.test/styles.css',
    defaultColor
  })

/** `saved` keeps the state of the webview, like VS Code does while it is hidden */
function openWebview(saved: { state?: unknown } = {}, defaultColor?: string) {
  const { window } = new JSDOM(render(defaultColor), {
    runScripts: 'outside-only',
    pretendToBeVisual: true
  })
  const messages: unknown[] = []
  Object.assign(window, {
    acquireVsCodeApi: () => ({
      postMessage: (message: unknown) =>
        messages.push(structuredClone(message)),
      getState: () => saved.state,
      setState: (state: unknown) => {
        saved.state = structuredClone(state)
      }
    })
  })
  window.eval(readWebviewFile('main.js'))

  const getElement = (id: string) => {
    const element = window.document.getElementById(id)
    assert.ok(element)
    return element
  }

  return {
    window,
    messages,
    getElement,
    send: (data: unknown) =>
      window.dispatchEvent(new window.MessageEvent('message', { data })),
    input: (id: string, value: string) => {
      const input = getElement(id) as InstanceType<
        typeof window.HTMLInputElement
      >
      input.value = value
      input.dispatchEvent(new window.Event('input'))
    },
    getSvgHtml: () => getElement('svgWrapper').shadowRoot?.innerHTML ?? '',
    close: () => window.close()
  }
}

describe('renderWebviewHtml', () => {
  it('only allows the script with the nonce of this render', () => {
    const html = render()
    const nonce = html.match(/script-src 'nonce-([^']+)'/)?.[1]

    assert.ok(nonce)
    assert.ok(html.includes(`<script nonce="${nonce}"`))
    assert.doesNotMatch(html, /script-src[^;]*unsafe-inline/)
    assert.doesNotMatch(html, /{{\w+}}/)
    assert.ok(!render().includes(nonce))
  })

  it('ignores default colors that try to inject markup', () => {
    const html = render('"><script>alert(1)</script>')
    assert.ok(!html.includes('alert(1)'))
    assert.ok(html.includes('value="#ffffff"'))
  })
})

describe('normalizeHexColor', () => {
  it('returns the format expected by the color input', () => {
    assert.strictEqual(normalizeHexColor('#1aF'), '#11aaFF')
    assert.strictEqual(normalizeHexColor('#123456'), '#123456')
    assert.strictEqual(normalizeHexColor('red'), '#ffffff')
    assert.strictEqual(normalizeHexColor(undefined), '#ffffff')
  })
})

describe('preview webview', () => {
  it('asks for the SVG when it is ready and shows its size', () => {
    const webview = openWebview()
    assert.deepStrictEqual(webview.messages, [{ type: 'ready' }])

    webview.send({ type: 'update', content: `<svg>${'ñ'.repeat(1024)}</svg>` })
    assert.strictEqual(webview.getElement('svgSize').textContent, '(2.0 KB)')

    webview.send({ type: 'clear' })
    assert.ok(!webview.getSvgHtml().includes('<svg'))
    assert.strictEqual(webview.getElement('svgSize').textContent, '')
    webview.close()
  })

  it('removes everything that could run code or leave the SVG', () => {
    const webview = openWebview()
    webview.send({
      type: 'update',
      content: `<svg onload="alert(1)">
        <script>alert(2)</script>
        <a href="https://evil.test"><path id="p" d="M0 0"/></a>
        <a xlink:href="javascript:alert(3)"><set attributeName="href" to="javascript:alert(4)"/></a>
        <foreignObject><iframe src="https://evil.test"></iframe><img src="x" onerror="alert(5)"></foreignObject>
        <use href="#p"/>
        <image href="data:image/png;base64,AAAA"/>
      </svg>`
    })

    const html = webview.getSvgHtml()
    assert.doesNotMatch(html, /alert|evil|<script|<iframe|onload|onerror/)
    assert.ok(html.includes('href="#p"'))
    assert.ok(html.includes('href="data:image/png;base64,AAAA"'))
    webview.close()
  })

  it('keeps the styles of the SVG inside its own tree', () => {
    const webview = openWebview()
    webview.send({
      type: 'update',
      content:
        '<svg><style>:root{--c:red} path{fill:var(--c)}</style><path d="M0 0"/></svg>'
    })

    assert.ok(webview.getSvgHtml().includes(':host{--c:red}'))
    assert.strictEqual(webview.getElement('svgWrapper').innerHTML, '')
    webview.close()
  })

  it('toggles the dark background and tells which state it is in', () => {
    const webview = openWebview()
    const button = webview.getElement('toggleDarkBgWrapper')
    const preview = webview.getElement('preview')

    button.click()
    assert.strictEqual(button.getAttribute('aria-pressed'), 'true')
    assert.ok(preview.classList.contains('dark-background'))

    button.click()
    assert.strictEqual(button.getAttribute('aria-pressed'), 'false')
    assert.ok(!preview.classList.contains('dark-background'))
    webview.close()
  })

  it('keeps the zoom while the SVG is edited, and resets it for another SVG', () => {
    const webview = openWebview()
    const zoomLevel = webview.getElement('zoomLevel')
    webview.send({ type: 'update', uri: 'file:///a.svg', content: '<svg/>' })

    webview.getElement('preview').click()
    assert.strictEqual(zoomLevel.textContent, '(150%)')

    webview.send({
      type: 'update',
      uri: 'file:///a.svg',
      content: '<svg></svg>'
    })
    assert.strictEqual(zoomLevel.textContent, '(150%)')

    webview.send({ type: 'update', uri: 'file:///b.svg', content: '<svg/>' })
    assert.strictEqual(zoomLevel.textContent, '(100%)')
    webview.close()
  })

  it('zooms in on click after panning', () => {
    const webview = openWebview()
    const preview = webview.getElement('preview')
    const zoomLevel = webview.getElement('zoomLevel')
    const mouse = (type: string, target: any, clientX = 0) =>
      target.dispatchEvent(
        new webview.window.MouseEvent(type, { bubbles: true, clientX })
      )

    preview.click()
    mouse('mousedown', preview)
    mouse('mousemove', webview.window, 50)
    mouse('mouseup', webview.window, 50)
    // The click that ends the pan doesn't zoom
    preview.click()
    assert.strictEqual(zoomLevel.textContent, '(150%)')

    webview.getElement('centerIconWrapper').click()
    mouse('mousedown', preview)
    mouse('mouseup', webview.window)
    preview.click()
    assert.strictEqual(zoomLevel.textContent, '(150%)')
    webview.close()
  })

  it('restores its state when it is shown again', () => {
    const saved = {}
    const first = openWebview(saved)
    first.send({ type: 'update', uri: 'file:///a.svg', content: '<svg/>' })
    first.getElement('preview').click()
    first.getElement('toggleDarkBgWrapper').click()
    first.input('colorPicker', '#00ff00')
    first.close()

    const second = openWebview(saved)
    second.send({ type: 'update', uri: 'file:///a.svg', content: '<svg/>' })
    assert.strictEqual(second.getElement('zoomLevel').textContent, '(150%)')
    assert.strictEqual(
      second.getElement('toggleDarkBgWrapper').getAttribute('aria-pressed'),
      'true'
    )
    assert.ok(
      second.getElement('preview').classList.contains('dark-background')
    )
    assert.strictEqual(
      (second.getElement('colorPicker') as HTMLInputElement).value,
      '#00ff00'
    )
    second.close()
  })

  it('uses a new default color instead of the one picked before it', () => {
    const saved = {}
    const first = openWebview(saved)
    first.input('colorPicker', '#00ff00')
    first.close()

    const second = openWebview(saved, '#0000ff')
    const picker = second.getElement('colorPicker') as any
    assert.strictEqual(picker.value, '#0000ff')
    second.close()
  })

  it('only enables the color picker when the SVG uses currentColor', () => {
    const webview = openWebview()
    const picker = webview.getElement('colorPickerWrapper')

    webview.send({ type: 'update', content: '<svg fill="red"></svg>' })
    assert.ok(picker.classList.contains('disabled'))

    webview.send({ type: 'update', content: '<svg fill="currentColor"></svg>' })
    assert.ok(!picker.classList.contains('disabled'))
    webview.close()
  })
})
