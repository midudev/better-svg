import { afterEach, describe, it, jest } from 'bun:test'
import assert from 'node:assert'
import {
  calculateSavings,
  debounce,
  ensureMinimumSize,
  formatBytes,
  propagateRootStroke
} from './utils.ts'

describe('formatBytes', () => {
  it('formats bytes below 1 KB as bytes', () => {
    assert.strictEqual(formatBytes(512), '512 bytes')
  })

  it('formats bytes at or above 1 KB as KB', () => {
    assert.strictEqual(formatBytes(1536), '1.50 KB')
  })
})

describe('calculateSavings', () => {
  it('returns the sizes and the percentage saved', () => {
    const result = calculateSavings('a'.repeat(2048), 'a'.repeat(1024))

    assert.strictEqual(result.originalSize, 2048)
    assert.strictEqual(result.optimizedSize, 1024)
    assert.strictEqual(result.savingPercent, '50.00')
  })
})

describe('propagateRootStroke', () => {
  it('copies root stroke to child shapes without an explicit stroke', () => {
    const svg =
      '<svg stroke="currentColor"><path d="M0 0" /><circle stroke="red" /></svg>'
    const result = propagateRootStroke(svg)
    const pathTag = result.match(/<path\b[^>]*>/)?.[0] ?? ''
    const circleTag = result.match(/<circle\b[^>]*>/)?.[0] ?? ''

    assert.match(pathTag, /\bstroke="currentColor"/)
    assert.match(circleTag, /\bstroke="red"/)
  })

  it('does not mistake elements whose name starts like a shape for one', () => {
    const svg =
      '<svg stroke="red"><linearGradient id="g"/><rect width="1"/></svg>'

    assert.strictEqual(
      propagateRootStroke(svg),
      '<svg stroke="red"><linearGradient id="g"/><rect width="1" stroke="red"/></svg>'
    )
  })
})

describe('debounce', () => {
  afterEach(() => {
    jest.useRealTimers()
  })

  it('runs once with the last arguments, unless it is disposed', () => {
    jest.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] })
    const calls: number[] = []
    const debounced = debounce((value: number) => calls.push(value), 100)

    debounced(1)
    debounced(2)
    jest.advanceTimersByTime(100)
    assert.deepStrictEqual(calls, [2])

    debounced(3)
    debounced.dispose()
    jest.advanceTimersByTime(100)
    assert.deepStrictEqual(calls, [2])
  })
})

describe('ensureMinimumSize', () => {
  it('does not confuse stroke-width with width', () => {
    assert.strictEqual(
      ensureMinimumSize('<svg stroke-width="2" width="24" height="24">', 48),
      '<svg stroke-width="2" width="48" height="48">'
    )
  })

  it('supports viewBox values separated by commas and ignores empty ones', () => {
    assert.strictEqual(
      ensureMinimumSize('<svg viewBox="0,0,10,20">', 40),
      '<svg width="20" height="40" viewBox="0,0,10,20">'
    )
    assert.strictEqual(
      ensureMinimumSize('<svg viewBox="0 0 0 0">', 40),
      '<svg width="40" height="40" viewBox="0 0 0 0">'
    )
  })

  it('scales explicit small dimensions', () => {
    const svg = '<svg width="12" height="6"><path /></svg>'

    assert.strictEqual(
      ensureMinimumSize(svg, 24),
      '<svg width="24" height="12"><path /></svg>'
    )
  })

  it('adds dimensions from viewBox when missing', () => {
    const svg = '<svg viewBox="0 0 10 20"><path /></svg>'

    assert.strictEqual(
      ensureMinimumSize(svg, 40),
      '<svg width="20" height="40" viewBox="0 0 10 20"><path /></svg>'
    )
  })

  it('adds dimensions to uppercase SVG tags', () => {
    const svg = '<SVG viewBox="0 0 10 20"><path /></SVG>'

    assert.strictEqual(
      ensureMinimumSize(svg, 40),
      '<SVG width="20" height="40" viewBox="0 0 10 20"><path /></SVG>'
    )
  })

  it('keeps dimensions when either side is already large enough', () => {
    const svg = '<svg width="24" height="12"><path /></svg>'

    assert.strictEqual(ensureMinimumSize(svg, 24), svg)
  })
})
