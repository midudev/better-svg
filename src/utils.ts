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

export function isSvgFile(fileName: string): boolean {
  return fileName.toLowerCase().endsWith('.svg')
}

/**
 * Delays `fn` until `delay` ms have passed without new calls
 */
export function debounce<Args extends unknown[]>(
  fn: (...args: Args) => void,
  delay: number
): ((...args: Args) => void) & { dispose: () => void } {
  let timeout: NodeJS.Timeout | undefined
  const dispose = () => clearTimeout(timeout)

  return Object.assign(
    (...args: Args) => {
      dispose()
      timeout = setTimeout(() => fn(...args), delay)
    },
    { dispose }
  )
}

/**
 * Formats bytes into a readable string (bytes or KB)
 */
export function formatBytes(bytes: number): string {
  if (bytes < 1024) return `${bytes} bytes`
  return `${(bytes / 1024).toFixed(2)} KB`
}

export function formatKilobytes(bytes: number): string {
  return `${(bytes / 1024).toFixed(2)} KB`
}

/**
 * Calculates savings between original and optimized content
 */
export function calculateSavings(
  originalContent: string,
  optimizedContent: string
) {
  const originalSize = Buffer.byteLength(originalContent, 'utf8')
  const optimizedSize = Buffer.byteLength(optimizedContent, 'utf8')
  const savingPercent = (
    originalSize === 0
      ? 0
      : ((originalSize - optimizedSize) / originalSize) * 100
  ).toFixed(2)

  return {
    originalSize,
    optimizedSize,
    savingPercent,
    originalSizeFormatted: formatBytes(originalSize),
    optimizedSizeFormatted: formatBytes(optimizedSize)
  }
}

export function propagateRootStroke(svgContent: string): string {
  const svgOpenTagMatch = svgContent.match(/<svg[^>]*>/i)
  if (!svgOpenTagMatch) return svgContent

  const svgOpenTag = svgOpenTagMatch[0]
  const stroke = getAttribute(svgOpenTag, 'stroke')

  if (!stroke) {
    return svgContent
  }

  const shapeElements = [
    'path',
    'line',
    'polyline',
    'polygon',
    'circle',
    'ellipse',
    'rect'
  ]
  const shapeRegex = new RegExp(
    `<(${shapeElements.join('|')})([^>]*?)(\\/?>)`,
    'gi'
  )

  return svgContent.replace(shapeRegex, (match, tagName, attrs, ending) => {
    if (getAttribute(attrs, 'stroke') !== null) {
      return match
    }

    return `<${tagName}${attrs || ''} stroke="${stroke}"${ending}`
  })
}

export function ensureMinimumSize(svgContent: string, minSize: number): string {
  return svgContent.replace(/<svg\b[^>]*>/i, (tag) => {
    const width = getAttribute(tag, 'width')
    const height = getAttribute(tag, 'height')

    if (!width && !height) {
      const size = scaleToSize(getViewBoxSize(tag), minSize)
      return addRootSvgAttributes(
        tag,
        `width="${size.width}" height="${size.height}"`
      )
    }

    const current = { width: parsePixels(width), height: parsePixels(height) }
    if (
      !current.width ||
      !current.height ||
      current.width >= minSize ||
      current.height >= minSize
    ) {
      return tag
    }

    const size = scaleToSize(current, minSize)
    return tag
      .replace(attributeRegex('width'), `width="${size.width}"`)
      .replace(attributeRegex('height'), `height="${size.height}"`)
  })
}

interface Size {
  width: number
  height: number
}

function getViewBoxSize(svgOpenTag: string): Size {
  const [, , width = 0, height = 0] = (
    getAttribute(svgOpenTag, 'viewBox') ?? ''
  )
    .trim()
    .split(/[\s,]+/)
    .map(Number)

  return width > 0 && height > 0 ? { width, height } : { width: 1, height: 1 }
}

function scaleToSize({ width, height }: Size, size: number): Size {
  const scale = size / Math.max(width, height)
  return {
    width: Math.round(width * scale),
    height: Math.round(height * scale)
  }
}

function parsePixels(value: string | null): number {
  return /^\d+(?:\.\d+)?(?:px)?$/.test(value ?? '')
    ? parseFloat(value ?? '')
    : 0
}

/**
 * Matches a whole attribute name: `width` must not match `stroke-width`.
 */
function attributeRegex(name: string, flags = 'i'): RegExp {
  return new RegExp(
    `(?<![\\w:.-])${escapeRegExp(name)}\\s*=\\s*(["'])([\\s\\S]*?)\\1`,
    flags
  )
}

export function getAttribute(attrs: string, name: string): string | null {
  return attrs.match(attributeRegex(name))?.[2] ?? null
}

export function removeAttribute(attrs: string, name: string): string {
  return attrs.replace(attributeRegex(name, 'gi'), '')
}

function addRootSvgAttributes(svgContent: string, attributes: string): string {
  return svgContent.replace(/<svg\b/i, (match) => `${match} ${attributes}`)
}

function escapeRegExp(value: string): string {
  return value.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')
}
