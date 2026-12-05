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

import {
  convertJsxToPreviewSvg,
  stripTemplatePlaceholders,
  type OptimizationOptions
} from './svgTransform'
import { findElements, replaceElements } from './svgElements'
import {
  ensureMinimumSize,
  getAttribute,
  propagateRootStroke,
  removeAttribute
} from './utils'

export type SvgPreviewKind = 'svg' | 'symbol' | 'use'

export interface SvgPreviewCandidate {
  kind: SvgPreviewKind
  source: string
  previewSvg: string
  startIndex: number
  length: number
}

export interface SvgPreviewOptions extends OptimizationOptions {
  contrastColor: string
  minSize: number
}

interface SvgSymbolDefinition {
  source: string
  attrs: string
}

type SymbolLookup = () => Map<string, SvgSymbolDefinition>

interface PreviewElement {
  kind: SvgPreviewKind
  startIndex: number
  length: number
}

// Larger SVGs are not useful as a gutter icon or hover and are slow to convert.
const MAX_SOURCE_LENGTH = 250_000
// Every <use> embeds its symbol, so a small document can expand into gigabytes.
const MAX_TOTAL_PREVIEW_LENGTH = 20_000_000

export function collectSvgPreviewCandidates(
  documentText: string,
  options: SvgPreviewOptions
): SvgPreviewCandidate[] {
  const getSymbols = createSymbolLookup(documentText, options)
  const candidates: SvgPreviewCandidate[] = []
  let totalLength = 0

  for (const element of findPreviewElements(documentText)) {
    const candidate = buildCandidate(documentText, element, getSymbols, options)
    if (!candidate) {
      continue
    }

    totalLength += candidate.previewSvg.length
    if (totalLength > MAX_TOTAL_PREVIEW_LENGTH) {
      break
    }
    candidates.push(candidate)
  }

  return candidates
}

export function findSvgPreviewAtOffset(
  documentText: string,
  offset: number,
  options: SvgPreviewOptions
): SvgPreviewCandidate | null {
  const getSymbols = createSymbolLookup(documentText, options)
  const elements = findPreviewElements(documentText)
    .filter(
      ({ startIndex, length }) =>
        offset >= startIndex && offset <= startIndex + length
    )
    .sort((a, b) => a.length - b.length)

  for (const element of elements) {
    const candidate = buildCandidate(documentText, element, getSymbols, options)
    if (candidate) {
      return candidate
    }
  }

  return null
}

export function svgToDataUri(svgContent: string): string {
  const base64Svg = Buffer.from(svgContent).toString('base64')
  return `data:image/svg+xml;base64,${base64Svg}`
}

function findPreviewElements(documentText: string): PreviewElement[] {
  return (['svg', 'symbol', 'use'] as const)
    .flatMap((kind) =>
      findElements(documentText, kind)
        // Only <use> has something to render when it is self-closing
        .filter(({ selfClosing }) => kind === 'use' || !selfClosing)
        .map(({ start, end }) => ({
          kind,
          startIndex: start,
          length: end - start
        }))
    )
    .sort((a, b) => a.startIndex - b.startIndex || a.length - b.length)
}

function buildCandidate(
  documentText: string,
  { kind, startIndex, length }: PreviewElement,
  getSymbols: SymbolLookup,
  options: SvgPreviewOptions
): SvgPreviewCandidate | null {
  if (length > MAX_SOURCE_LENGTH) {
    return null
  }

  const source = documentText.slice(startIndex, startIndex + length)
  const previewSvg =
    kind === 'svg'
      ? buildSvgPreview(source, getSymbols, options)
      : kind === 'symbol'
        ? buildSymbolPreview(source, options)
        : buildUsePreview(source, getSymbols, options)

  return previewSvg ? { kind, source, previewSvg, startIndex, length } : null
}

/** Symbols are only parsed the first time a `<use>` needs them. */
function createSymbolLookup(
  documentText: string,
  options: SvgPreviewOptions
): SymbolLookup {
  let symbols: Map<string, SvgSymbolDefinition> | undefined

  return () => {
    if (!symbols) {
      symbols = new Map()
      for (const { start, end } of findElements(documentText, 'symbol')) {
        if (end - start > MAX_SOURCE_LENGTH) {
          continue
        }

        const source = convertJsxToPreviewSvg(
          documentText.slice(start, end),
          options
        )
        const attrs = source.match(/^<symbol\b([^>]*)>/i)?.[1] ?? ''
        const id = getAttribute(attrs, 'id')
        if (id) {
          symbols.set(id, { source, attrs })
        }
      }
    }

    return symbols
  }
}

function buildSvgPreview(
  source: string,
  getSymbols: SymbolLookup,
  options: SvgPreviewOptions
): string | null {
  const svgContent = convertJsxToPreviewSvg(source, options)
  return preparePreviewSvg(
    resolveUseReferences(svgContent, getSymbols),
    options
  )
}

function buildSymbolPreview(
  source: string,
  options: SvgPreviewOptions
): string | null {
  const symbolContent = convertJsxToPreviewSvg(source, options)
  const match = symbolContent.match(
    /^<symbol\b([^>]*)>([\s\S]*)<\/symbol\s*>$/i
  )
  if (!match) {
    return null
  }

  const attrs = omitId(match[1] ?? '')
  return preparePreviewSvg(`<svg${attrs}>${match[2] ?? ''}</svg>`, options)
}

function buildUsePreview(
  source: string,
  getSymbols: SymbolLookup,
  options: SvgPreviewOptions
): string | null {
  const useContent = convertJsxToPreviewSvg(source, options)
  const referenceId = getUseReferenceId(useContent)
  if (!referenceId) {
    return null
  }

  const symbol = getSymbols().get(referenceId)
  if (!symbol) {
    return null
  }

  const rootAttrs = omitId(symbol.attrs)
  return preparePreviewSvg(
    `<svg${rootAttrs}><defs>${symbol.source}</defs>${useContent}</svg>`,
    options
  )
}

function resolveUseReferences(
  svgContent: string,
  getSymbols: SymbolLookup
): string {
  const referencedIds = getUseReferenceIds(svgContent)
  if (referencedIds.length === 0) {
    return svgContent
  }

  const ownIds = getSymbolIds(svgContent)
  const missingIds = referencedIds.filter((id) => !ownIds.has(id))
  if (missingIds.length === 0) {
    return svgContent
  }

  const symbols = getSymbols()
  const referenceIds = missingIds.filter((id) => symbols.has(id))
  if (referenceIds.length === 0) {
    return svgContent
  }

  const defs = referenceIds
    .map((id) => symbols.get(id)?.source)
    .filter((source): source is string => Boolean(source))
    .join('')

  const firstReferenceId = referenceIds[0]
  if (!firstReferenceId) {
    return svgContent
  }

  let resolvedSvg = ensureRootViewBox(svgContent, symbols.get(firstReferenceId))
  resolvedSvg = resolvedSvg.replace(
    /<svg\b[^>]*>/i,
    (match) => `${match}<defs>${defs}</defs>`
  )

  return resolvedSvg
}

function preparePreviewSvg(
  svgContent: string,
  options: SvgPreviewOptions
): string | null {
  let previewSvg = stripTemplatePlaceholders(svgContent)

  // Check this first, so unrenderable SVGs don't cost more than this
  const validationContent = replaceElements(previewSvg, 'style', () => '')
  if (validationContent.includes('{') || validationContent.includes('}')) {
    return null
  }

  previewSvg = ensureXmlns(previewSvg)
  previewSvg = previewSvg.replace(/currentColor/g, options.contrastColor)
  previewSvg = propagateRootStroke(previewSvg)
  previewSvg = ensureMinimumSize(previewSvg, options.minSize)

  return previewSvg
}

function ensureXmlns(svgContent: string): string {
  const svgOpenTagMatch = svgContent.match(/<svg[^>]*>/i)
  const hasXmlnsInRoot =
    svgOpenTagMatch && /xmlns\s*=\s*["']/.test(svgOpenTagMatch[0])

  if (hasXmlnsInRoot) {
    return svgContent
  }

  return svgContent.replace(/<svg/i, '<svg xmlns="http://www.w3.org/2000/svg"')
}

function ensureRootViewBox(
  svgContent: string,
  symbol: SvgSymbolDefinition | undefined
): string {
  if (!symbol) {
    return svgContent
  }

  const svgOpenTagMatch = svgContent.match(/<svg[^>]*>/i)
  if (!svgOpenTagMatch || /\bviewBox\s*=/.test(svgOpenTagMatch[0])) {
    return svgContent
  }

  const viewBox = getAttribute(symbol.attrs, 'viewBox')
  if (!viewBox) {
    return svgContent
  }

  return svgContent.replace(
    /<svg\b[^>]*>/i,
    (tag) => `${tag.slice(0, -1)} viewBox="${viewBox}">`
  )
}

function getSymbolIds(svgContent: string): Set<string | null> {
  return new Set(
    [...svgContent.matchAll(/<symbol\b[^>]*>/gi)].map(([tag]) =>
      getAttribute(tag, 'id')
    )
  )
}

function getUseReferenceIds(svgContent: string): string[] {
  const referenceIds = findElements(svgContent, 'use')
    .map(({ start, end }) => getUseReferenceId(svgContent.slice(start, end)))
    .filter((id): id is string => id !== null)

  return [...new Set(referenceIds)]
}

function getUseReferenceId(useTag: string): string | null {
  const href =
    getAttribute(useTag, 'href') ?? getAttribute(useTag, 'xlink:href')
  if (!href?.startsWith('#')) {
    return null
  }

  return href.slice(1)
}

function omitId(attrs: string): string {
  return ` ${removeAttribute(attrs, 'id').trim()}`
}
