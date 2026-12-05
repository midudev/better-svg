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

import { replaceElements } from './svgElements.ts'

const BASE64_SUFFIX = '__'

interface Base64Codec {
  prefix: string
  /** Matches every token of this codec */
  tokens: RegExp
  encode: (content: string) => string
  decode: (token: string) => string | null
}

/**
 * Hides code that isn't valid XML from SVGO behind `__<NAME>_BASE64__…__`
 * tokens, which only contain characters that are safe in an attribute value.
 */
function createBase64Codec(name: string): Base64Codec {
  const prefix = `__${name}_BASE64__`

  return {
    prefix,
    tokens: new RegExp(`${prefix}[A-Za-z0-9+/=]*${BASE64_SUFFIX}`, 'g'),
    encode: (content) =>
      prefix + Buffer.from(content).toString('base64') + BASE64_SUFFIX,
    decode: (token) =>
      token.startsWith(prefix) && token.endsWith(BASE64_SUFFIX)
        ? decodeBase64(token.slice(prefix.length, -BASE64_SUFFIX.length))
        : null
  }
}

function decodeBase64(value: string): string {
  return Buffer.from(value, 'base64').toString('utf-8')
}

function decodeTokens(
  content: string,
  codec: Base64Codec,
  wrap = (code: string) => code
): string {
  return content.replace(codec.tokens, (token) => {
    const decoded = codec.decode(token)
    return decoded === null ? token : wrap(decoded)
  })
}

const jsxCodec = createBase64Codec('JSX')
const bladeCodec = createBase64Codec('BLADE')
const templateCodec = createBase64Codec('TPL')
const rawCodec = createBase64Codec('RAW')
// Attribute values that hold one of these tokens must be hidden from SVGO
const PROTECTED_PREFIXES = [jsxCodec, bladeCodec, templateCodec].map(
  ({ prefix }) => prefix
)

const JSX_TOKEN_REGEX =
  /=(["'])__JSX_BASE64__([A-Za-z0-9+/=]*)__\1|__JSX_BASE64__([A-Za-z0-9+/=]*)__/g
// Real Blade directives are short; the limit keeps unclosed ones cheap to scan.
const MAX_BLADE_ARGUMENTS_LENGTH = 2000

// Svelte: on:, bind:, class:, use:, let:, animate:, transition:
// Vue: v-, :, @
// Astro: client:
const DIRECTIVE_PREFIX =
  'v-|client:|on:|bind:|class:|use:|let:|animate:|transition:|[:@]'
const DIRECTIVE_NAME_REGEX = new RegExp(`^(?:${DIRECTIVE_PREFIX})`)
const DIRECTIVE_ATTRIBUTE_REGEX = new RegExp(
  `(?:\\s|^)(?:${DIRECTIVE_PREFIX})[a-zA-Z0-9-.:]+`
)

/**
 * Restores every encoded JSX expression, including the ones nested in others:
 * `{show && <path d={d} />}`.
 */
function restoreJsxExpressions(content: string): string {
  return content.replace(
    JSX_TOKEN_REGEX,
    (_match, _quote, attributeValue, textValue) => {
      const decoded = decodeBase64(attributeValue ?? textValue)
      const expression = `{${restoreJsxExpressions(decoded)}}`
      return attributeValue === undefined ? expression : `=${expression}`
    }
  )
}

export interface OptimizationOptions {
  /**
   * Whether to transform attributes to/from camelCase (e.g. strokeWidth <-> stroke-width)
   * and class <-> className.
   * Typically true for React/JSX, false for Astro/Vue/SVG.
   */
  useCamelCase?: boolean
  /** Keep the JSX comments between elements instead of removing them */
  keepComments?: boolean
}

/**
 * Map of JSX camelCase attributes to SVG kebab-case attributes
 */
export const jsxToSvgAttributeMap: Record<string, string> = {
  // Stroke attributes
  strokeWidth: 'stroke-width',
  strokeLinecap: 'stroke-linecap',
  strokeLinejoin: 'stroke-linejoin',
  strokeDasharray: 'stroke-dasharray',
  strokeDashoffset: 'stroke-dashoffset',
  strokeMiterlimit: 'stroke-miterlimit',
  strokeOpacity: 'stroke-opacity',
  // Fill attributes
  fillOpacity: 'fill-opacity',
  fillRule: 'fill-rule',
  // Clip attributes
  clipPath: 'clip-path',
  clipRule: 'clip-rule',
  // Font attributes
  fontFamily: 'font-family',
  fontSize: 'font-size',
  fontStyle: 'font-style',
  fontWeight: 'font-weight',
  // Text attributes
  textAnchor: 'text-anchor',
  textDecoration: 'text-decoration',
  dominantBaseline: 'dominant-baseline',
  alignmentBaseline: 'alignment-baseline',
  baselineShift: 'baseline-shift',
  // Gradient/filter attributes
  stopColor: 'stop-color',
  stopOpacity: 'stop-opacity',
  colorInterpolation: 'color-interpolation',
  colorInterpolationFilters: 'color-interpolation-filters',
  floodColor: 'flood-color',
  floodOpacity: 'flood-opacity',
  lightingColor: 'lighting-color',
  // Marker attributes
  markerStart: 'marker-start',
  markerMid: 'marker-mid',
  markerEnd: 'marker-end',
  // Other attributes
  paintOrder: 'paint-order',
  vectorEffect: 'vector-effect',
  shapeRendering: 'shape-rendering',
  imageRendering: 'image-rendering',
  pointerEvents: 'pointer-events',
  xlinkHref: 'xlink:href'
}

/**
 * Create the reverse map: SVG kebab-case to JSX camelCase
 */
export const svgToJsxAttributeMap: Record<string, string> = Object.fromEntries(
  Object.entries(jsxToSvgAttributeMap).map(([jsx, svg]) => [svg, jsx])
)

const jsxToSvgNames = new Map([
  ...Object.entries(jsxToSvgAttributeMap),
  ['className', 'class']
] as [string, string][])
const svgToJsxNames = new Map([
  ...Object.entries(svgToJsxAttributeMap),
  ['class', 'className']
] as [string, string][])

function renameAttributes(content: string, names: Map<string, string>): string {
  return content.replace(
    /(?<![\w:.-])([a-zA-Z][\w:-]*)=/g,
    (_match, name) => `${names.get(name) ?? name}=`
  )
}

const BLADE_DIRECTIVE_NAMES = new Set([
  'aware',
  'auth',
  'break',
  'case',
  'checked',
  'class',
  'continue',
  'default',
  'disabled',
  'else',
  'elseif',
  'empty',
  'endauth',
  'endempty',
  'endenv',
  'enderror',
  'endfor',
  'endforeach',
  'endforelse',
  'endfragment',
  'endguest',
  'endif',
  'endisset',
  'endonce',
  'endprepend',
  'endproduction',
  'endpush',
  'endsession',
  'endswitch',
  'endunless',
  'endwhile',
  'env',
  'error',
  'for',
  'foreach',
  'forelse',
  'fragment',
  'guest',
  'if',
  'isset',
  'once',
  'php',
  'prepend',
  'production',
  'props',
  'push',
  'readonly',
  'required',
  'selected',
  'session',
  'style',
  'switch',
  'unless',
  'while'
])

const BLADE_DIRECTIVES_WITHOUT_PARENTHESES = new Set([
  'auth',
  'break',
  'continue',
  'default',
  'else',
  'endauth',
  'endempty',
  'endenv',
  'enderror',
  'endfor',
  'endforeach',
  'endforelse',
  'endfragment',
  'endguest',
  'endif',
  'endisset',
  'endonce',
  'endprepend',
  'endproduction',
  'endpush',
  'endsession',
  'endswitch',
  'endunless',
  'endwhile',
  'guest',
  'php',
  'production'
])

function isLikelyBladeEcho(content: string): boolean {
  const expression = content
    .replace(/^\{\{\s*/, '')
    .replace(/\s*\}\}$/, '')
    .replace(/^\{!!\s*/, '')
    .replace(/\s*!!\}$/, '')
    .trim()

  return /(?:\$|->|::|^__\s*\(|^route\s*\(|^asset\s*\(|^config\s*\(|^old\s*\(|^csrf_)/.test(
    expression
  )
}

// Both stop at the next opening marker, so unclosed echoes don't rescan the text.
const BLADE_ECHO_REGEX = /\{\{(?:(?!\{\{)[\s\S])*?\}\}/y
const BLADE_RAW_ECHO_REGEX = /\{!!(?:(?!\{!!)[\s\S])*?!!\}/y

function findBladeEchoEnd(content: string, startIdx: number): number | null {
  if (content[startIdx] !== '{') {
    return null
  }

  BLADE_ECHO_REGEX.lastIndex = startIdx
  const echo = BLADE_ECHO_REGEX.exec(content)
  if (echo) {
    return isLikelyBladeEcho(echo[0]) ? startIdx + echo[0].length : null
  }

  BLADE_RAW_ECHO_REGEX.lastIndex = startIdx
  const rawEcho = BLADE_RAW_ECHO_REGEX.exec(content)
  return rawEcho ? startIdx + rawEcho[0].length : null
}

/**
 * Returns the index right after the bracket that closes the one at `openIdx`,
 * ignoring brackets inside strings and, between braces, inside comments.
 */
function findBalancedEnd(
  content: string,
  openIdx: number,
  open: string,
  close: string,
  limit = content.length
): number | null {
  let balance = 1
  let quote = ''
  let hasBlockComments = open === '{'
  // Only comments on their own line count: `//` may also be part of a URL
  let isLineBlank = false

  for (let i = openIdx + 1; i < limit; i++) {
    const char = content.charAt(i)

    if (quote) {
      if (char === '\\') i++
      else if (char === quote) quote = ''
    } else if (hasBlockComments && content.startsWith('/*', i)) {
      const end = content.indexOf('*/', i + 2)
      if (end === -1) hasBlockComments = false
      else i = end + 1
    } else if (open === '{' && isLineBlank && content.startsWith('//', i)) {
      const end = content.indexOf('\n', i)
      if (end === -1) return null
      i = end
      continue
    } else if (char === '"' || char === "'" || char === '`') {
      quote = char
    } else if (char === open) {
      balance++
    } else if (char === close && --balance === 0) {
      return i + 1
    }

    isLineBlank = char === '\n' || (isLineBlank && /\s/.test(char))
  }

  return null
}

const BLADE_NAME_REGEX = /[a-zA-Z_][a-zA-Z0-9_]*/y

function findBladeDirectiveEnd(
  content: string,
  startIdx: number
): number | null {
  if (content[startIdx] !== '@' || content[startIdx - 1] === '@') {
    return null
  }

  BLADE_NAME_REGEX.lastIndex = startIdx + 1
  const nameMatch = BLADE_NAME_REGEX.exec(content)
  if (!nameMatch) {
    return null
  }

  const name = nameMatch[0]
  if (!BLADE_DIRECTIVE_NAMES.has(name)) {
    return null
  }

  const afterNameIdx = startIdx + 1 + name.length
  if (content[afterNameIdx] === '(') {
    return findBalancedEnd(
      content,
      afterNameIdx,
      '(',
      ')',
      Math.min(content.length, afterNameIdx + MAX_BLADE_ARGUMENTS_LENGTH)
    )
  }

  if (BLADE_DIRECTIVES_WITHOUT_PARENTHESES.has(name)) {
    return afterNameIdx
  }

  return null
}

function containsBladeSyntax(content: string): boolean {
  for (let i = 0; i < content.length; i++) {
    if (
      findBladeEchoEnd(content, i) !== null ||
      findBladeDirectiveEnd(content, i) !== null
    ) {
      return true
    }
  }

  return false
}

function replaceBladeAttributeValues(tagContent: string): string {
  return tagContent.replace(
    /(?<![^\s=<>/])([^\s=<>/]+)(\s*=\s*)(["'])([\s\S]*?)\3/g,
    (match, attr, equals, quote, value) => {
      if (!containsBladeSyntax(value)) {
        return match
      }

      return `${attr}${equals}${quote}${bladeCodec.encode(value)}${quote}`
    }
  )
}

/**
 * Scans the tag that starts at `startIdx`, skipping quoted values and Blade
 * syntax (both may contain `>`). Calls `onBladeToken` with the range of each
 * Blade echo or directive outside quotes, and returns the index after the `>`
 * that closes the tag.
 */
function scanTag(
  content: string,
  startIdx: number,
  onBladeToken?: (start: number, end: number) => void
): number | null {
  let quote = ''

  for (let i = startIdx + 1; i < content.length;) {
    const char = content[i]

    if (quote) {
      if (char === quote && content[i - 1] !== '\\') quote = ''
      i++
    } else if (char === '"' || char === "'") {
      quote = char
      i++
    } else if (char === '>') {
      return i + 1
    } else {
      const tokenEnd =
        findBladeEchoEnd(content, i) ?? findBladeDirectiveEnd(content, i)
      if (tokenEnd === null) {
        i++
      } else {
        onBladeToken?.(i, tokenEnd)
        i = tokenEnd
      }
    }
  }

  return null
}

function replaceBladeTokensInTag(
  tag: string,
  createTokenAttribute: (token: string) => string
): string {
  let result = ''
  let copiedIndex = 0

  scanTag(tag, 0, (start, end) => {
    result +=
      tag.slice(copiedIndex, start) +
      createTokenAttribute(tag.slice(start, end))
    copiedIndex = end
  })

  return result + tag.slice(copiedIndex)
}

function replaceBladeSyntaxInTags(content: string): string {
  let result = ''
  let currentIndex = 0
  let bladeTokenIndex = 0

  const createTokenAttribute = (token: string): string =>
    `data-better-svg-temp-blade-${bladeTokenIndex++}="${bladeCodec.encode(token)}"`

  while (currentIndex < content.length) {
    const tagStartIdx = content.indexOf('<', currentIndex)
    if (tagStartIdx === -1) break

    const tagEndIdx = scanTag(content, tagStartIdx)
    if (tagEndIdx === null) break

    let tag = content.slice(tagStartIdx, tagEndIdx)
    if (!/^<[/!?]/.test(tag)) {
      tag = replaceBladeTokensInTag(
        replaceBladeAttributeValues(tag),
        createTokenAttribute
      )
    }

    result += content.slice(currentIndex, tagStartIdx) + tag
    currentIndex = tagEndIdx
  }

  return result + content.slice(currentIndex)
}

/**
 * Detects if the SVG content contains JSX-specific syntax
 * (camelCase attributes, expression values like {2}, className, etc.)
 */
export function isJsxSvg(svgContent: string): boolean {
  if (containsBladeSyntax(svgContent)) {
    return true
  }

  // Check for className and any known JSX camelCase attributes
  for (const [, name] of svgContent.matchAll(/\b([a-zA-Z]+)=/g)) {
    if (name && jsxToSvgNames.has(name)) {
      return true
    }
  }

  // Check for Astro/Svelte/Vue directives with : or @
  if (DIRECTIVE_ATTRIBUTE_REGEX.test(svgContent)) {
    return true
  }

  // Check for line comments // (common in JSX)
  if (/^[ \t]*\/\//m.test(svgContent)) {
    return true
  }

  // Check for any {expression}, {...spread}, {/* comment */} or {{interpolation}}
  // We exclude <style> tags as they naturally contain braces in CSS
  const contentWithoutStyles = replaceElements(svgContent, 'style', () => '')
  const braceIdx = contentWithoutStyles.indexOf('{')
  return braceIdx !== -1 && contentWithoutStyles.includes('}', braceIdx)
}

/**
 * Replaces every balanced `{...}` that starts with `marker` (whose last brace
 * is at `braceOffset`). Stops at the first unbalanced one: the rest is malformed.
 */
function replaceBraces(
  content: string,
  marker: string,
  braceOffset: number,
  replacer: (expression: string) => string
): string {
  let result = ''
  let currentIndex = 0

  while (currentIndex < content.length) {
    const startIdx = content.indexOf(marker, currentIndex)
    if (startIdx === -1) break

    const end = findBalancedEnd(content, startIdx + braceOffset, '{', '}')
    if (end === null) break

    result +=
      content.slice(currentIndex, startIdx) +
      replacer(content.slice(startIdx + marker.length, end - 1))
    currentIndex = end
  }

  return result + content.slice(currentIndex)
}

/** Replaces JSX expressions like ={...} with ="..." */
function replaceJsxExpressions(content: string): string {
  return replaceBraces(
    content,
    '={',
    1,
    (expression) => `="${jsxCodec.encode(expression)}"`
  )
}

/** Replaces expressions in text content, like <text>{value}</text> */
function replaceTextInterpolations(
  content: string,
  keepComments = false
): string {
  let result = ''
  let currentIndex = 0
  let scannedIndex = 0
  // Whether the last angle bracket before the current position is a ">"
  let isText = false

  while (currentIndex < content.length) {
    const startIdx = content.indexOf('{', currentIndex)
    if (startIdx === -1) break

    for (; scannedIndex < startIdx; scannedIndex++) {
      const char = content[scannedIndex]
      if (char === '>') isText = true
      else if (char === '<') isText = false
    }

    const isComment = content.startsWith('/*', startIdx + 1)
    if (!isComment && (!isText || content[startIdx - 1] === '=')) {
      result += content.slice(currentIndex, startIdx + 1)
      currentIndex = startIdx + 1
      continue
    }

    const end = findBalancedEnd(content, startIdx, '{', '}')
    if (end === null) break

    result += content.slice(currentIndex, startIdx)
    if (!isComment || (keepComments && isText)) {
      result += jsxCodec.encode(content.slice(startIdx + 1, end - 1))
    }
    currentIndex = end
    // Angle brackets inside the expression are not tags of this level
    scannedIndex = end
  }

  return result + content.slice(currentIndex)
}

function replaceJsxSpreads(content: string): string {
  let spreadIndex = 0
  return replaceBraces(
    content,
    '{...',
    0,
    (expression) =>
      `data-spread-${spreadIndex++}="${jsxCodec.encode(expression.trim())}"`
  )
}

/**
 * Encodes template-literal interpolations like `${expr}` into Base64 tokens.
 * This keeps embedded SVG strings (e.g. `const icon = `<svg fill="${color}">...`)
 * renderable: the `${...}` braces would otherwise break JSX brace parsing and
 * trip the preview's brace validation. Tokens are restored on the way back.
 */
function replaceTemplateInterpolations(content: string): string {
  return replaceBraces(content, '${', 1, templateCodec.encode)
}

/**
 * Removes leftover template-interpolation tokens so previews render cleanly
 * (e.g. `fill="${color}"` becomes `fill=""` rather than showing the token).
 */
export function stripTemplatePlaceholders(content: string): string {
  return content.replace(templateCodec.tokens, '')
}

/**
 * JSX allows `// comment` lines between attributes, but XML doesn't. In text
 * content those lines are just text.
 */
function removeLineCommentsInTags(content: string): string {
  let scannedIndex = 0
  let isTag = false

  return content.replace(/^[ \t]*\/\/.*$/gm, (line, offset) => {
    for (; scannedIndex < offset; scannedIndex++) {
      const char = content[scannedIndex]
      if (char === '<') isTag = true
      else if (char === '>') isTag = false
    }

    if (!isTag) {
      return line
    }
    scannedIndex = offset + line.length
    return ''
  })
}

function protectEncodedAttributes(content: string): string {
  // Protect any attribute that has a Base64 encoded value OR is a framework directive
  // Matches: attr="..." or just attr (boolean)
  // We avoid \b because it doesn't work with prefix like : or @
  return content.replace(
    /([a-zA-Z0-9-:@.]+)(?:=(["'])([\s\S]*?)\2)?/g,
    (match, attr, quote, value, offset) => {
      // Ensure it's an attribute (preceded by whitespace or <tag)
      const prevChar = content[offset - 1]
      if (prevChar && !/\s|<|>/.test(prevChar)) return match

      // Skip if it's already a temp attribute
      if (attr.startsWith('data-better-svg-temp-')) return match

      // Decide if we should protect this attribute
      const isEncoded = PROTECTED_PREFIXES.some((prefix) =>
        value?.includes(prefix)
      )

      if (!isEncoded && !DIRECTIVE_NAME_REGEX.test(attr)) {
        return match
      }

      // Sanitize attribute name for use in data- attribute
      const safeAttr = attr
        .replace(/:/g, '__COLON__')
        .replace(/@/g, '__AT__')
        .replace(/\./g, '__DOT__')

      if (value !== undefined) {
        // Code such as `a && b` or `foo("bar")` is not a valid XML attribute value
        const safeValue = /["&<>{}\n]/.test(value)
          ? rawCodec.encode(quote + value + quote)
          : value
        return `data-better-svg-temp-${safeAttr}="${safeValue}"`
      } else {
        // Boolean attribute
        return `data-better-svg-temp-${safeAttr}="__BOOLEAN__"`
      }
    }
  )
}

function restoreEncodedAttributes(content: string): string {
  // Restore protected attributes
  return content.replace(
    /data-better-svg-temp-([a-zA-Z0-9-_]+)="([^"]*)"/g,
    (match, safeAttr, value) => {
      if (/^blade-\d+$/.test(safeAttr)) {
        return bladeCodec.decode(value) ?? match
      }

      const attr = safeAttr
        .replace(/__COLON__/g, ':')
        .replace(/__AT__/g, '@')
        .replace(/__DOT__/g, '.')

      if (value === '__BOOLEAN__') {
        return attr
      }
      return `${attr}=${rawCodec.decode(value) ?? `"${value}"`}`
    }
  )
}

const STATIC_VALUE_REGEX =
  /^\s*(?:(-?[\d.]+)|"([^"<&]*)"|'([^'"<&]*)'|`([^`"<&]*)`)\s*$/

/**
 * Converts JSX to an SVG that can be rendered: attributes with a literal value,
 * like `strokeWidth={2}`, are applied. The result can't be converted back.
 */
export function convertJsxToPreviewSvg(
  svgContent: string,
  options: OptimizationOptions
): string {
  return convertJsxToSvg(svgContent, options).replace(
    /data-better-svg-temp-([\w-]+)="(__JSX_BASE64__[^"]*)"/g,
    (match, safeAttr, token) => {
      const literal = jsxCodec.decode(token)?.match(STATIC_VALUE_REGEX)
      const value = literal?.slice(1).find((group) => group !== undefined)
      if (value === undefined || value.includes(templateCodec.prefix)) {
        return match
      }
      return `${safeAttr.replace(/__COLON__/g, ':')}="${value}"`
    }
  )
}

const STYLE_BLOCK_PLACEHOLDER = '__BESVG_STYLE_BLOCK_'
const STYLE_BLOCK_TOKEN_REGEX = new RegExp(
  `${STYLE_BLOCK_PLACEHOLDER}(\\d+)__`,
  'g'
)

/**
 * Pull every `<style>…</style>` block out of the content and replace it with a
 * neutral placeholder. CSS naturally uses braces (`.foo{fill:red}`), which the
 * JSX brace handling would otherwise mistake for text interpolations and
 * base64-encode, corrupting the stylesheet (the preview then renders black).
 * `isJsxSvg` already excludes `<style>` blocks, so the conversion must leave
 * them untouched as well.
 */
function maskStyleBlocks(content: string, store: string[]): string {
  return replaceElements(content, 'style', (block) => {
    const token = `${STYLE_BLOCK_PLACEHOLDER}${store.length}__`
    store.push(block)
    return token
  })
}

function restoreStyleBlocks(content: string, store: string[]): string {
  if (store.length === 0) {
    return content
  }

  return content.replace(
    STYLE_BLOCK_TOKEN_REGEX,
    (match, index) => store[Number(index)] ?? match
  )
}

/**
 * Converts JSX SVG syntax to valid SVG XML
 * - Converts expression values {2} to "2"
 * - Converts className to class (if useCamelCase is true)
 * - Converts camelCase attributes to kebab-case (if useCamelCase is true)
 */
export function convertJsxToSvg(
  svgContent: string,
  options: OptimizationOptions = { useCamelCase: true }
): string {
  // Protect <style> CSS from the JSX brace transforms below; restored at the end.
  const styleBlocks: string[] = []
  svgContent = maskStyleBlocks(svgContent, styleBlocks)

  // Encode template-literal interpolations like ${expr} first so their braces
  // don't interfere with JSX brace parsing or the preview's brace validation.
  svgContent = replaceTemplateInterpolations(svgContent)

  // Convert Blade-only attributes/directives into temporary SVG attributes.
  if (containsBladeSyntax(svgContent)) {
    svgContent = replaceBladeSyntaxInTags(svgContent)
  }

  // Convert JSX expression values like {2} to "2"
  svgContent = replaceJsxExpressions(svgContent)

  // Convert text interpolations like <text>{val}</text>
  svgContent = replaceTextInterpolations(svgContent, options.keepComments)

  // Convert spread attributes {...props} to data-spread-i="props"
  // Using robust parser for nested braces
  svgContent = replaceJsxSpreads(svgContent)

  // The code is already encoded, so its comments are safe from this
  svgContent = removeLineCommentsInTags(svgContent)

  if (options.useCamelCase) {
    // Convert className to class and camelCase attributes to kebab-case
    svgContent = renameAttributes(svgContent, jsxToSvgNames)
  }

  // Protect all attributes with encoded values from SVGO
  // This handles style, event handlers, and anything else that is dynamically encoded
  svgContent = protectEncodedAttributes(svgContent)

  // Restore the untouched <style> blocks pulled out at the start.
  svgContent = restoreStyleBlocks(svgContent, styleBlocks)

  return svgContent
}

/**
 * Converts SVG XML syntax back to JSX
 * - Converts class to className (if useCamelCase is true)
 * - Converts kebab-case attributes to camelCase (if useCamelCase is true)
 */
export function convertSvgToJsx(
  svgContent: string,
  options: OptimizationOptions = { useCamelCase: true }
): string {
  // Restore protected attributes first
  svgContent = restoreEncodedAttributes(svgContent)

  // Decode Blade expressions (also the ones in attribute values) before the
  // JSX expressions.
  svgContent = decodeTokens(svgContent, bladeCodec)

  if (options.useCamelCase) {
    // Convert class to className and kebab-case attributes to camelCase
    svgContent = renameAttributes(svgContent, svgToJsxNames)
  }

  // Restore spread attributes
  svgContent = svgContent.replace(
    /\bdata-spread-\d+="([^"]*)"/g,
    (match, value) => {
      // Other values are attributes of the author that happen to share the name
      const decoded = jsxCodec.decode(value)
      return decoded === null ? match : `{...${decoded}}`
    }
  )

  svgContent = restoreJsxExpressions(svgContent)

  // Restore template-literal interpolations: token -> ${expr}
  svgContent = decodeTokens(svgContent, templateCodec, (code) => `\${${code}}`)

  return svgContent
}

/**
 * Prepares JSX SVG content for SVGO optimization
 * Returns the converted SVG and metadata about whether conversion was applied
 */
export function prepareForOptimization(
  svgContent: string,
  options: OptimizationOptions = { useCamelCase: true }
): {
  preparedSvg: string
  wasJsx: boolean
} {
  const wasJsx = isJsxSvg(svgContent)

  if (wasJsx) {
    return {
      preparedSvg: convertJsxToSvg(svgContent, options),
      wasJsx: true
    }
  }

  return {
    preparedSvg: svgContent,
    wasJsx: false
  }
}

/**
 * Converts optimized SVG back to JSX if the original was JSX
 */
export function finalizeAfterOptimization(
  optimizedSvg: string,
  wasJsx: boolean,
  options: OptimizationOptions = { useCamelCase: true }
): string {
  if (wasJsx) {
    return convertSvgToJsx(optimizedSvg, options)
  }

  return optimizedSvg
}

/**
 * SVGO always emits double-quoted attributes. When the SVG was authored with
 * single-quoted attributes — typically because it lives inside a double-quoted
 * JS/TS string literal — re-emitting double quotes would break the surrounding
 * string. This restores the author's original quote style so the optimized SVG
 * can be dropped back in place safely.
 */
export function matchAttributeQuoteStyle(
  optimizedSvg: string,
  originalSvg: string
): string {
  const usesSingleQuotes = /=\s*'[^']*'/.test(originalSvg)
  const usesDoubleQuotes = /=\s*"[^"]*"/.test(originalSvg)

  // Only act when the original used single quotes exclusively; otherwise keep
  // SVGO's double quotes (the safe default for JSX and backtick templates).
  if (!usesSingleQuotes || usesDoubleQuotes) {
    return optimizedSvg
  }

  // Convert attr="value" -> attr='value', but bail on any value that itself
  // contains a single quote (swapping would produce invalid markup).
  let canSwapAll = true
  const swapped = optimizedSvg.replace(/="([^"]*)"/g, (match, value) => {
    if (value.includes("'")) {
      canSwapAll = false
      return match
    }
    return `='${value}'`
  })

  return canSwapAll ? swapped : optimizedSvg
}
