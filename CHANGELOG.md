# Change Log

All notable changes to the "Better SVG" extension will be documented in this file.

## [0.5.2] - 2026-12-05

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
- A root `stroke` is no longer copied to elements whose name starts like a shape, such as `<linearGradient>`
- Messages about optimized files show small sizes in bytes, like hovers do
- Editing an SVG no longer resets the zoom of the preview panel: it is only reset when another SVG is shown
- Gutter icons are only shown in supported languages, like hovers
- Gutter icons are updated in every visible editor, not only in the active one
- Hovers work in unsaved files and diffs, like gutter icons; they only offer to optimize documents that can be edited
- Clicking the preview zooms in again after panning and centering the SVG
- `betterSvg.autoReveal` reveals the preview panel when it is collapsed, without taking the focus from the editor, and not when diffing SVG files
- Changing `betterSvg.defaultColor` updates the preview panel without reloading the window
- Optimizing an inline JSX SVG no longer turns an attribute named like `data-spread-1` into a spread
- **Optimize SVG** is also available for files with an uppercase `.SVG` extension
- The Marketplace shows this change log: it is included in the extension package, with the `NOTICE` file

### Performance

- Editing or hovering large files no longer freezes the editor (a 780 KB script without SVGs took 12 seconds on every edit)
- Gutter icons are reused while typing and released when the document is closed
- The extension activates about 8 times faster: SVGO (96% of its code) is only loaded the first time an SVG is optimized
- The preview panel no longer stays in memory while it is hidden; its zoom, color and background are restored when it is shown again
- SVGs are no longer sent to the preview panel while it is hidden: it gets the current one when it is shown
- Documents that use many times a symbol that can't be previewed are processed about 12 times faster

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
