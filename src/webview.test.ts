import { describe, it } from 'node:test'
import assert from 'node:assert'
import { readFileSync } from 'node:fs'
import { JSDOM } from 'jsdom'
import { normalizeHexColor, renderWebviewHtml } from './webviewHtml'

const readWebviewFile = (name: string) =>
  readFileSync(new URL(`./webview/${name}`, import.meta.url), 'utf8')

const render = (defaultColor = '#ff0000') =>
  renderWebviewHtml(readWebviewFile('index.html'), {
    cspSource: 'https://csp.test',
    scriptUri: 'https://csp.test/main.js',
    stylesUri: 'https://csp.test/styles.css',
    defaultColor
  })

function openWebview() {
  const { window } = new JSDOM(render(), {
    runScripts: 'outside-only',
    pretendToBeVisual: true
  })
  const messages: unknown[] = []
  Object.assign(window, {
    acquireVsCodeApi: () => ({
      postMessage: (message: unknown) => messages.push(structuredClone(message))
    })
  })
  window.eval(readWebviewFile('main.js'))

  const getElement = (id: string) => {
    const element = window.document.getElementById(id)
    assert.ok(element)
    return element
  }

  return {
    messages,
    getElement,
    send: (data: unknown) =>
      window.dispatchEvent(new window.MessageEvent('message', { data })),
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
