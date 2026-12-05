import { describe, it } from 'node:test'
import assert from 'node:assert'
import { findElements, replaceElements } from './svgElements.ts'

const find = (content: string, tagName = 'svg') =>
  findElements(content, tagName).map(({ start, end }) =>
    content.slice(start, end)
  )

describe('findElements', () => {
  it('returns nested elements as part of the outermost one', () => {
    const svg = '<svg><svg><path/></svg><circle/></svg>'
    assert.deepStrictEqual(find(`a ${svg} b ${svg}`), [svg, svg])
  })

  it('ignores unclosed tags and stray closing tags', () => {
    assert.deepStrictEqual(find('</svg> "<svg" <svg a="1"><path/></svg>'), [
      '<svg a="1"><path/></svg>'
    ])
  })

  it('does not match tags that only share the prefix', () => {
    assert.deepStrictEqual(find('<svg-icon></svg-icon><user></user>'), [])
    assert.deepStrictEqual(find('<user></user>', 'use'), [])
  })

  it('finds self-closing elements whose attributes contain ">"', () => {
    const use = '<use onClick={() => a > b} title="/>" href="#a" />'
    assert.deepStrictEqual(find(`<g>${use}</g>`, 'use'), [use])
  })
})

describe('replaceElements', () => {
  it('replaces only the matching elements', () => {
    assert.strictEqual(
      replaceElements(
        'a<style>b{}</style>c<style>d</style>',
        'style',
        () => '-'
      ),
      'a-c-'
    )
  })
})
