import { describe, it } from 'node:test'
import assert from 'node:assert'
import {
  collectSvgPreviewCandidates,
  findSvgPreviewAtOffset,
  svgToDataUri,
  type SvgPreviewOptions
} from './svgPreview.ts'

const previewOptions: SvgPreviewOptions = {
  contrastColor: '#000000',
  minSize: 16,
  useCamelCase: false
}

describe('collectSvgPreviewCandidates', () => {
  it('keeps existing inline svg previews working', () => {
    const [candidate] = collectSvgPreviewCandidates(
      '<svg viewBox="0 0 24 24"><path fill="currentColor" d="M0 0h24v24H0z"/></svg>',
      previewOptions
    )

    assert.ok(candidate)
    assert.strictEqual(candidate.kind, 'svg')
    assert.ok(
      candidate.previewSvg.includes('xmlns="http://www.w3.org/2000/svg"')
    )
    assert.ok(candidate.previewSvg.includes('width="16" height="16"'))
    assert.ok(candidate.previewSvg.includes('fill="#000000"'))
  })

  it('creates renderable previews for symbol definitions', () => {
    const documentText = `<svg class="hidden">
      <symbol id="icon-clock" viewBox="0 0 24 24">
        <circle cx="12" cy="12" r="10"/>
        <path d="M12 6v6l4 2"/>
      </symbol>
    </svg>`

    const symbolCandidate = collectSvgPreviewCandidates(
      documentText,
      previewOptions
    ).find((candidate) => candidate.kind === 'symbol')

    assert.ok(symbolCandidate)
    assert.ok(
      symbolCandidate.previewSvg.startsWith(
        '<svg width="16" height="16" xmlns="http://www.w3.org/2000/svg"'
      )
    )
    assert.ok(symbolCandidate.previewSvg.includes('viewBox="0 0 24 24"'))
    assert.ok(
      symbolCandidate.previewSvg.includes('<circle cx="12" cy="12" r="10"/>')
    )
    assert.ok(!symbolCandidate.previewSvg.includes('<symbol'))
  })

  it('resolves use references inside svg previews from symbols in the same document', () => {
    const documentText = `<svg class="hidden">
      <symbol id="icon-location" viewBox="0 0 24 24">
        <path d="M12 0C7.8 0 4 3.4 4 8"/>
      </symbol>
    </svg>
    <svg class="w-5 h-5"><use href="#icon-location"/></svg>`

    const useSvgCandidate = collectSvgPreviewCandidates(
      documentText,
      previewOptions
    ).find(
      (candidate) =>
        candidate.kind === 'svg' && candidate.source.includes('<use')
    )

    assert.ok(useSvgCandidate)
    assert.ok(useSvgCandidate.previewSvg.includes('viewBox="0 0 24 24"'))
    assert.ok(
      useSvgCandidate.previewSvg.includes('<defs><symbol id="icon-location"')
    )
    assert.ok(
      useSvgCandidate.previewSvg.includes('<use href="#icon-location"/>')
    )
  })

  it('creates standalone previews for use references', () => {
    const documentText = `<svg class="hidden">
      <symbol id="icon-location" viewBox="0 0 24 24">
        <path d="M12 0C7.8 0 4 3.4 4 8"/>
      </symbol>
    </svg>
    <svg class="w-5 h-5"><use href="#icon-location"/></svg>`

    const useCandidate = collectSvgPreviewCandidates(
      documentText,
      previewOptions
    ).find((candidate) => candidate.kind === 'use')

    assert.ok(useCandidate)
    assert.ok(
      useCandidate.previewSvg.includes('<defs><symbol id="icon-location"')
    )
    assert.ok(useCandidate.previewSvg.includes('<use href="#icon-location"/>'))
    assert.ok(useCandidate.previewSvg.includes('viewBox="0 0 24 24"'))
  })

  it('resolves JSX xlinkHref use references', () => {
    const documentText = `<svg>
      <symbol id="icon-clock" viewBox="0 0 24 24"><circle cx="12" cy="12" r="10"/></symbol>
    </svg>
    <svg><use xlinkHref="#icon-clock" /></svg>`

    const useSvgCandidate = collectSvgPreviewCandidates(documentText, {
      ...previewOptions,
      useCamelCase: true
    }).find(
      (candidate) =>
        candidate.kind === 'svg' && candidate.source.includes('xlinkHref')
    )

    assert.ok(useSvgCandidate)
    assert.ok(
      useSvgCandidate.previewSvg.includes('<defs><symbol id="icon-clock"')
    )
    assert.ok(useSvgCandidate.previewSvg.includes('xlink:href="#icon-clock"'))
  })

  it('ignores use references without a matching symbol', () => {
    const candidates = collectSvgPreviewCandidates(
      '<use href="#missing"/>',
      previewOptions
    )

    assert.deepStrictEqual(candidates, [])
  })

  it('detects svg tags whose closing angle bracket is on a later line', () => {
    const documentText = `<svg
      viewBox="0 0 24 24"
    >
      <path d="M0 0h24v24H0z"/>
    </svg
    >`

    const [candidate] = collectSvgPreviewCandidates(
      documentText,
      previewOptions
    )

    assert.ok(candidate)
    assert.strictEqual(candidate.kind, 'svg')
    assert.ok(candidate.source.endsWith('</svg\n    >'))
    assert.ok(candidate.previewSvg.includes('<path d="M0 0h24v24H0z"/>'))
  })

  it('detects a multiline icon whose closing tag bracket is on its own line (e.g. formatted Astro/HTML)', () => {
    // Mirrors a Lucide-style icon as emitted by some HTML formatters, where the
    // closing `</svg>` is split as `</svg\n>`.
    const documentText = `<a href="/info">
  <svg
    xmlns="http://www.w3.org/2000/svg"
    width="24"
    height="24"
    viewBox="0 0 24 24"
    fill="none"
    stroke="currentColor"
    stroke-width="2"
    stroke-linecap="round"
    stroke-linejoin="round"
  >
    <circle cx="12" cy="12" r="10"></circle>
    <line x1="12" y1="8" x2="12" y2="12"></line>
    <line x1="12" y1="16" x2="12.01" y2="16"></line>
  </svg
>
</a>`

    const candidates = collectSvgPreviewCandidates(documentText, previewOptions)
    assert.strictEqual(candidates.length, 1)

    const [candidate] = candidates
    assert.ok(candidate)
    assert.strictEqual(candidate.kind, 'svg')
    assert.ok(candidate.source.endsWith('</svg\n>'))
    assert.ok(candidate.previewSvg.includes('<circle cx="12" cy="12" r="10"'))

    // Hovering anywhere inside the icon (here on the first child) must resolve it.
    const offset = documentText.indexOf('<circle') + 1
    const hovered = findSvgPreviewAtOffset(documentText, offset, previewOptions)
    assert.ok(hovered)
    assert.strictEqual(hovered.kind, 'svg')
  })

  it('detects inline svg markup exported inside a string literal', () => {
    const documentText =
      'export const iconCashierOutline = \'<svg viewBox="0 0 24 24"><path d="M0 0h24v24H0z"/></svg>\''
    const offset = documentText.indexOf('<path') + 1
    const candidate = findSvgPreviewAtOffset(
      documentText,
      offset,
      previewOptions
    )

    assert.ok(candidate)
    assert.strictEqual(candidate.kind, 'svg')
    assert.strictEqual(candidate.startIndex, documentText.indexOf('<svg'))
    assert.ok(candidate.previewSvg.includes('viewBox="0 0 24 24"'))
  })

  it('detects a multiline icon with a split </svg\n> closing tag inside a template literal', () => {
    // The exact scenario reported: a Lucide-style icon assigned to a JS/TS
    // template literal, with the closing bracket formatted on its own line.
    const documentText = `const documentText = \`<a href="/info">
  <svg
    xmlns="http://www.w3.org/2000/svg"
    width="24"
    height="24"
    viewBox="0 0 24 24"
    fill="none"
    stroke="currentColor"
    stroke-width="2"
    stroke-linecap="round"
    stroke-linejoin="round"
  >
    <circle cx="12" cy="12" r="10"></circle>
    <line x1="12" y1="8" x2="12" y2="12"></line>
    <line x1="12" y1="16" x2="12.01" y2="16"></line>
  </svg
>
</a>\``

    const candidates = collectSvgPreviewCandidates(documentText, previewOptions)
    assert.strictEqual(candidates.length, 1)

    const [candidate] = candidates
    assert.ok(candidate)
    assert.strictEqual(candidate.kind, 'svg')
    assert.strictEqual(candidate.startIndex, documentText.indexOf('<svg'))
    assert.ok(candidate.source.endsWith('</svg\n>'))
    assert.ok(candidate.previewSvg.includes('<circle cx="12" cy="12" r="10"'))

    // Hovering inside the icon must also resolve it.
    const offset = documentText.indexOf('<circle') + 1
    const hovered = findSvgPreviewAtOffset(documentText, offset, previewOptions)
    assert.ok(hovered)
    assert.strictEqual(hovered.kind, 'svg')
  })

  it('detects an svg inside a template literal with ${} interpolations', () => {
    const documentText = [
      'const icon = `<svg',
      '  viewBox="0 0 24 24"',
      '  class="${cls}"',
      '  fill="${color}"',
      '>',
      '  <circle cx="12" cy="12" r="10"></circle>',
      '  <text>${label}</text>',
      '</svg>`'
    ].join('\n')

    const offset = documentText.indexOf('<circle') + 1
    const candidate = findSvgPreviewAtOffset(
      documentText,
      offset,
      previewOptions
    )

    assert.ok(candidate)
    assert.strictEqual(candidate.kind, 'svg')
    assert.strictEqual(candidate.startIndex, documentText.indexOf('<svg'))
    // The interpolation tokens must not leak into the rendered preview.
    assert.ok(!candidate.previewSvg.includes('${'))
    assert.ok(!candidate.previewSvg.includes('__TPL_BASE64__'))
    assert.ok(candidate.previewSvg.includes('<circle cx="12" cy="12" r="10"'))
  })

  it('collects a single candidate spanning an interpolated svg (gutter)', () => {
    const documentText =
      'const icon = `<svg viewBox="0 0 24 24" fill="${color}"><circle cx="12" cy="12" r="10"/></svg>`'

    const candidates = collectSvgPreviewCandidates(documentText, previewOptions)
    assert.strictEqual(candidates.length, 1)

    const [candidate] = candidates
    assert.ok(candidate)
    assert.strictEqual(candidate.startIndex, documentText.indexOf('<svg'))
    // The matched source must still include the raw interpolation.
    assert.ok(candidate.source.includes('fill="${color}"'))
    assert.ok(candidate.source.endsWith('</svg>'))
    // ...but the rendered preview must be clean of interpolation artifacts.
    assert.ok(!candidate.previewSvg.includes('${'))
    assert.ok(!candidate.previewSvg.includes('__TPL_BASE64__'))
  })
})

describe('collectSvgPreviewCandidates with hostile or huge documents', () => {
  // Each of these used to block the extension host for seconds or minutes
  const documents = {
    'code without any svg': 'function a() { return { b: 1 } }\n'.repeat(50_000),
    'unclosed svg tags': '<svg a="1">'.repeat(50_000),
    'unclosed interpolations': `<svg>${'{{ a '.repeat(40_000)}</svg>`,
    'unclosed expressions': `<svg ${'a={ '.repeat(50_000)}></svg>`,
    'unclosed styles': `<svg>${'<style'.repeat(40_000)}</svg>`,
    'unclosed comments': `<svg>${'{/*'.repeat(60_000)}</svg>`,
    'thousands of different references': `<svg>${Array.from(
      { length: 12_000 },
      (_, index) => `<use href="#${index}"/>`
    ).join('')}</svg>`,
    'references to a symbol that can not be rendered':
      `<svg><symbol id="a" stroke="red">${'<path d="M0 0"/>'.repeat(10_000)}{ </symbol></svg>` +
      '<use href="#a"/>'.repeat(5000),
    'long words next to Blade': `<svg @if($a)${'a'.repeat(200_000)}></svg>`
  }

  for (const [name, documentText] of Object.entries(documents)) {
    it(`handles ${name}`, () => {
      const start = performance.now()
      collectSvgPreviewCandidates(documentText, previewOptions)
      assert.ok(performance.now() - start < 1500)
    })
  }

  it('limits how much a document can expand through <use>', () => {
    const symbol = `<symbol id="a">${'<path d="M0 0"/>'.repeat(10_000)}</symbol>`
    const candidates = collectSvgPreviewCandidates(
      `<svg>${symbol}</svg>${'<use href="#a"/>'.repeat(10_000)}`,
      previewOptions
    )
    assert.ok(candidates.length < 200)
  })
})

describe('JSX values in previews', () => {
  it('applies literal values and ignores the dynamic ones', () => {
    const [candidate] = collectSvgPreviewCandidates(
      '<svg width={8} height={"8"} viewBox="0 0 8 8"><path strokeWidth={2} fill={\'red\'} stroke={color} clipPath={`url(#${id})`} /></svg>',
      { ...previewOptions, useCamelCase: true }
    )

    assert.ok(candidate)
    const { previewSvg } = candidate
    assert.ok(previewSvg.includes('width="16" height="16"'))
    assert.ok(previewSvg.includes('<path stroke-width="2" fill="red"'))
    assert.doesNotMatch(previewSvg, / (stroke|clip-path)="/)
  })
})

describe('findSvgPreviewAtOffset', () => {
  it('prefers the nested use preview over the surrounding svg preview', () => {
    const documentText = `<svg><symbol id="icon" viewBox="0 0 10 10"><path d="M0 0h10v10H0z"/></symbol></svg>
    <svg><use href="#icon"/></svg>`
    const offset = documentText.indexOf('<use') + 1
    const candidate = findSvgPreviewAtOffset(
      documentText,
      offset,
      previewOptions
    )

    assert.strictEqual(candidate?.kind, 'use')
  })
})

describe('svgToDataUri', () => {
  it('encodes renderable svg as an image data uri', () => {
    const dataUri = svgToDataUri(
      '<svg xmlns="http://www.w3.org/2000/svg"></svg>'
    )

    assert.ok(dataUri.startsWith('data:image/svg+xml;base64,'))
  })
})
