import * as vscode from 'vscode'
import { isJsxLanguage } from './consts.ts'
import {
  finalizeAfterOptimization,
  matchAttributeQuoteStyle,
  prepareForOptimization
} from './svgTransform.ts'
import { calculateSavings, formatBytes } from './utils.ts'
import { getSvgoPlugins, type SvgoOptions } from './svgoPlugins.ts'

/**
 * Read the SVGO options from the user's configuration, allowing callers to
 * override specific values (e.g. inline/framework optimization always needs to
 * preserve classes and unknown attributes regardless of the user setting).
 */
export function getSvgoOptions(
  overrides: Partial<SvgoOptions> = {}
): SvgoOptions {
  const config = vscode.workspace.getConfiguration('betterSvg')

  return {
    removeClasses: config.get<boolean>('removeClasses', true),
    removeComments: config.get<boolean>('removeComments', true),
    removeDoctype: config.get<boolean>('removeDoctype', true),
    cleanupIds: config.get<boolean>('cleanupIds', false),
    // Out of range values make SVGO throw
    floatPrecision: Math.min(
      Math.max(Math.round(config.get<number>('floatPrecision', 3)) || 0, 0),
      10
    ),
    multipass: config.get<boolean>('multipass', true),
    ...overrides
  }
}

export async function optimizeSvgDocument(document: vscode.TextDocument) {
  await replaceWithOptimized(
    document,
    new vscode.Range(
      document.positionAt(0),
      document.positionAt(document.getText().length)
    ),
    (source) => runSvgo(source, getSvgoOptions())
  )
}

export async function optimizeSvgInline(
  document: vscode.TextDocument,
  range: vscode.Range
) {
  // Inline/framework SVGs must keep classes and unknown attributes (v-if,
  // className, on:click, ...), so removeClasses is always forced off here.
  const svgoOptions = getSvgoOptions({ removeClasses: false })
  const options = {
    keepComments: !svgoOptions.removeComments,
    useCamelCase: isJsxLanguage(document.languageId)
  }

  await replaceWithOptimized(document, range, async (source) => {
    // Prepare SVG for optimization (convert JSX to valid SVG if needed)
    const { preparedSvg, wasJsx } = prepareForOptimization(source, options)

    const optimized = await runSvgo(preparedSvg, svgoOptions)

    // Preserve the author's quote style so optimizing an SVG embedded in a
    // double-quoted string literal doesn't break the surrounding string.
    return matchAttributeQuoteStyle(
      finalizeAfterOptimization(optimized, wasJsx, options),
      source
    )
  })
}

/**
 * SVGO is most of the size of the extension: it is only loaded the first time
 * something is optimized, so it doesn't slow down every activation.
 */
async function runSvgo(source: string, options: SvgoOptions): Promise<string> {
  const { optimize } = await import('svgo/browser')
  return optimize(source, {
    multipass: options.multipass,
    floatPrecision: options.floatPrecision,
    plugins: getSvgoPlugins(options, source)
  }).data
}

async function replaceWithOptimized(
  document: vscode.TextDocument,
  range: vscode.Range,
  optimizeSource: (source: string) => Promise<string>
) {
  try {
    const source = document.getText(range)
    const optimized = await optimizeSource(source)

    const edit = new vscode.WorkspaceEdit()
    edit.replace(document.uri, range, optimized)
    if (!(await vscode.workspace.applyEdit(edit))) {
      throw new Error('the document could not be edited')
    }

    const { originalSize, optimizedSize, savingPercent } = calculateSavings(
      source,
      optimized
    )
    vscode.window.showInformationMessage(
      `SVG optimized. Reduced from ${formatBytes(originalSize)} to ${formatBytes(optimizedSize)} (${savingPercent}% saved)`
    )
  } catch (error) {
    vscode.window.showErrorMessage(`Failed to optimize SVG: ${error}`)
  }
}
