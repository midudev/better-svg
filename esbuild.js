const esbuild = require('esbuild')

const production = process.argv.includes('--production')
const watch = process.argv.includes('--watch')

/**
 * SVGO is ~95% of the bundle and is only needed to optimize. Emitting it as
 * dist/svgo.js keeps it out of dist/extension.js, so activating the extension
 * doesn't have to load it.
 * @type {import('esbuild').Plugin}
 */
const lazySvgoPlugin = {
  name: 'lazy-svgo',

  setup(build) {
    build.onResolve({ filter: /^svgo\/browser$/ }, ({ kind }) =>
      kind === 'dynamic-import' ? { path: './svgo.js', external: true } : null
    )
  }
}

async function main() {
  const ctx = await esbuild.context({
    entryPoints: { extension: 'src/extension.ts', svgo: 'svgo/browser' },
    bundle: true,
    format: 'cjs',
    minify: true,
    sourcemap: !production,
    sourcesContent: false,
    platform: 'node',
    // Node.js version of the oldest supported VS Code (1.85)
    target: 'node18',
    outdir: 'dist',
    external: ['vscode'],
    // Load the external dist/svgo.js with require(): it is CommonJS
    supported: { 'dynamic-import': false },
    logLevel: 'warning',
    plugins: [
      lazySvgoPlugin,
      /* add to the end of plugins array */
      esbuildProblemMatcherPlugin
    ]
  })
  if (watch) {
    await ctx.watch()
  } else {
    await ctx.rebuild()
    await ctx.dispose()
  }
}

/**
 * @type {import('esbuild').Plugin}
 */
const esbuildProblemMatcherPlugin = {
  name: 'esbuild-problem-matcher',

  setup(build) {
    build.onStart(() => {
      console.log('[watch] build started')
    })
    build.onEnd((result) => {
      result.errors.forEach(({ text, location }) => {
        console.error(`✘ [ERROR] ${text}`)
        if (location == null) return
        console.error(
          `    ${location.file}:${location.line}:${location.column}:`
        )
      })
      console.log('[watch] build finished')
    })
  }
}

main().catch((e) => {
  console.error(e)
  process.exit(1)
})
