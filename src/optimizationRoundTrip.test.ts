import { describe, it } from 'node:test'
import assert from 'node:assert'
import { optimize } from 'svgo'
import { getSvgoPlugins } from './svgoPlugins.ts'
import {
  finalizeAfterOptimization,
  prepareForOptimization
} from './svgTransform.ts'

const plugins = getSvgoPlugins({
  removeClasses: false,
  removeComments: true,
  removeDoctype: true,
  cleanupIds: false,
  floatPrecision: 3,
  multipass: true
})

function optimizeInline(
  svg: string,
  useCamelCase: boolean,
  keepComments = false
): string {
  const { preparedSvg, wasJsx } = prepareForOptimization(svg, {
    useCamelCase,
    keepComments
  })
  const { data } = optimize(preparedSvg, { multipass: true, plugins })
  return finalizeAfterOptimization(data, wasJsx, { useCamelCase })
}

// Optimizing rewrites the user's source: the code inside must survive untouched
describe('inline optimization keeps the code of the attributes and text', () => {
  const path = '<path d="M0 0h24v24H0z"/>'
  const templates = [
    'v-if="a && b"',
    'v-if="a < b"',
    `:style='{"color": "red"}'`,
    `@click='foo("bar")'`,
    ':class="[\n  a,\n  b\n]"'
  ]
  const jsx = [
    `<svg onClick={() => a > b && c("x")}>${path}</svg>`,
    `<svg onClick={() => a("\\\\")} strokeWidth={2}>${path}</svg>`,
    '<svg><text>Hi {name} and {other}</text></svg>',
    '<svg>{show && <path strokeWidth={2} d={d} {...rest}/>}</svg>',
    `<svg className="a" data-class="b">${path}</svg>`
  ]

  for (const attribute of templates) {
    it(attribute, () => {
      const svg = `<svg ${attribute}>${path}</svg>`
      assert.strictEqual(optimizeInline(svg, false), svg)
    })
  }

  for (const svg of jsx) {
    it(svg, () => {
      assert.strictEqual(optimizeInline(svg, true), svg)
    })
  }

  it('keeps the comments inside event handlers', () => {
    const svg = `<svg onClick={() => {
  // don't remove this
  /* it's {code} */
  save()
}}>${path}</svg>`
    assert.strictEqual(optimizeInline(svg, true), svg)
  })

  it('keeps text that looks like a comment', () => {
    const svg = `<svg v-if="a"><text>a
// b</text></svg>`
    assert.ok(optimizeInline(svg, false).includes('// b'))
  })

  it('removes JSX comments only when asked to', () => {
    const svg = `<svg>{/* it's a star */}${path}</svg>`
    assert.strictEqual(optimizeInline(svg, true), `<svg>${path}</svg>`)
    assert.strictEqual(optimizeInline(svg, true, true), svg)
  })

  it('removes line comments between attributes, which are not valid XML', () => {
    const svg = `<svg
  // size={2}
  strokeWidth={2}>${path}</svg>`
    assert.strictEqual(
      optimizeInline(svg, true),
      `<svg strokeWidth={2}>${path}</svg>`
    )
  })
})
