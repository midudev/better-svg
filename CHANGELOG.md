# Change Log

All notable changes to the "Better SVG" extension will be documented in this file.

## [Unreleased]

### Security

- Scripts inside an SVG file can no longer run in the preview panel: the SVG is sanitized and the Content Security Policy only allows the extension's own script
- The `betterSvg.defaultColor` setting of a workspace can no longer inject markup in the preview panel
- The preview panel can no longer overwrite documents, and hovers can only run the optimize command

### Fixed

- Optimizing an inline SVG no longer writes `__JSX_BASE64__` tokens in the code when the text mixes words and expressions, or when expressions are nested
- Optimize inline SVGs whose attributes contain code such as `v-if="a && b"` or `@click='foo("bar")'`
- Optimizing from an outdated hover no longer edits the wrong part of the document
- Optimizing an SVG whose styles select shapes by name (`path { fill: red }`) no longer changes its colors
- Optimizing an inline SVG no longer removes the comments inside its event handlers
- The `betterSvg.removeComments` and `betterSvg.removeDoctype` settings can be disabled
- Previews apply literal JSX values such as `strokeWidth={2}`
- Show **Optimize SVG** in the context menu of the Explorer, as documented
- Nested SVGs, `stroke-width` before `width`, and 3-digit default colors are previewed correctly
- The styles of an SVG no longer affect the controls of the preview panel
- The preview panel shows the size of the current SVG instead of the previous one

### Performance

- Editing or hovering large files no longer freezes the editor (a 780 KB script without SVGs took 12 seconds on every edit)
- Gutter icons are reused while typing and released when the document is closed

## [0.5.1] - 2026-06-19

### Added

- Detect and preview inline SVGs embedded inside JavaScript/TypeScript string literals and template literals, including SVGs that use `${...}` interpolations
- Detect multiline icons whose closing tag bracket is split onto its own line (`</svg\n>`), as emitted by some formatters
- Disable the "Change currentColor" control in the preview panel when the SVG has no `currentColor` to change
- Example files (`examples/example.js`, `examples/example.ts`) showing SVG detection inside string literals
- Local install script (`scripts/install-local.sh` / `pnpm install:local`) to build, install, and reload the extension across VS Code and Cursor

### Fixed

- Preserve the author's attribute quote style after SVGO optimization, so optimizing an SVG embedded in a double-quoted string no longer breaks the surrounding string literal
- Preserve `<style>` blocks and template-literal interpolations through the JSX ⇄ SVG conversion used for optimization

## [0.1.0] - 2025-10-20

### Added

- Initial release
- Live SVG preview panel in Explorer sidebar
- Color picker for `currentColor` customization
- Dark background toggle for better SVG visualization
- Zoom and pan functionality (click to zoom, Alt+click to zoom out, Alt+scroll for smooth zoom)
- SVG optimization with SVGO integration
- Auto-reveal/collapse panel when opening/closing SVG files
- Configurable default color for SVG preview
- Grid background for transparent SVGs
- Bundled with esbuild for fast loading

### Features

- ✨ **Live Preview**: Real-time SVG preview in Explorer sidebar
- 🎨 **Color Control**: Change `currentColor` value dynamically
- 🌓 **Dark Mode**: Toggle dark background for light-colored SVGs
- 🔍 **Zoom & Pan**: Interactive zoom with Alt key support
- ⚡ **Optimization**: One-click SVG optimization with SVGO
- 📐 **Grid Background**: Checkerboard pattern for transparency
- ⚙️ **Configurable**: Auto-reveal and default color settings
