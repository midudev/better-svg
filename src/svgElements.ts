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

export interface ElementRange {
  start: number
  end: number
  selfClosing: boolean
}

/**
 * Finds the outermost `<tagName>` elements in any text (markup, JSX, strings...).
 *
 * Runs in linear time. A lazy regex such as `<svg[\s\S]*?<\/svg>` rescans the
 * rest of the document for every unclosed tag, which can freeze the extension
 * host, and it also cuts nested elements short.
 */
const tagRegexes = new Map<string, RegExp>()

/** Matches the opening and closing tags of `tagName` */
function tagRegex(tagName: string): RegExp {
  let regex = tagRegexes.get(tagName)
  if (!regex) {
    regex = new RegExp(`<${tagName}(?![\\w:.-])|</${tagName}\\s*>`, 'gi')
    tagRegexes.set(tagName, regex)
  }
  return regex
}

export function findElements(content: string, tagName: string): ElementRange[] {
  // matchAll() works on a copy of the regex, so sharing it is safe
  const tokens = [...content.matchAll(tagRegex(tagName))]
  const openTags: number[] = []
  const elements: ElementRange[] = []

  tokens.forEach((token, index) => {
    const tokenEnd = token.index + token[0].length

    if (token[0].startsWith('</')) {
      const start = openTags.pop()
      if (start !== undefined) {
        elements.push({ start, end: tokenEnd, selfClosing: false })
      }
      return
    }

    const limit = tokens[index + 1]?.index ?? content.length
    const selfClosingEnd = findSelfClosingEnd(content, tokenEnd, limit)
    if (selfClosingEnd === null) {
      openTags.push(token.index)
    } else {
      elements.push({
        start: token.index,
        end: selfClosingEnd,
        selfClosing: true
      })
    }
  })

  let lastEnd = 0
  return elements
    .sort((a, b) => a.start - b.start)
    .filter((element) => {
      if (element.start < lastEnd) {
        return false
      }
      lastEnd = element.end
      return true
    })
}

export function replaceElements(
  content: string,
  tagName: string,
  replacer: (source: string) => string
): string {
  let result = ''
  let currentIndex = 0

  for (const { start, end } of findElements(content, tagName)) {
    result +=
      content.slice(currentIndex, start) + replacer(content.slice(start, end))
    currentIndex = end
  }

  return result + content.slice(currentIndex)
}

/**
 * Returns where the opening tag ends if it is self-closing (`<use />`). Quotes
 * and braces are skipped because JSX attributes may contain `>` or `/>`.
 */
function findSelfClosingEnd(
  content: string,
  from: number,
  limit: number
): number | null {
  let quote = ''
  let depth = 0

  for (let i = from; i < limit; i++) {
    const char = content.charAt(i)

    if (quote) {
      if (char === quote) quote = ''
    } else if (char === '"' || char === "'" || char === '`') {
      quote = char
    } else if (char === '{') {
      depth++
    } else if (char === '}') {
      depth--
    } else if (char === '>' && depth <= 0) {
      return content[i - 1] === '/' ? i + 1 : null
    }
  }

  return null
}
