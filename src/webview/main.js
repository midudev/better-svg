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

const $ = document.querySelector.bind(document)
const vscode = acquireVsCodeApi()

;(function () {
  const preview = $('#preview')
  const svgWrapper = $('#svgWrapper')
  const colorPicker = $('#colorPicker')
  const colorPickerWrapper = $('#colorPickerWrapper')
  const colorSwatch = $('#colorSwatch')
  const toggleDarkBgWrapper = $('#toggleDarkBgWrapper')
  const centerIconWrapper = $('#centerIconWrapper')
  const optimizeWrapper = $('#optimizeWrapper')
  const zoomLevel = $('#zoomLevel')
  const svgSize = $('#svgSize')
  const previewFillRatio = 0.8
  const minScale = 0.1
  const maxScale = 10

  // The webview is discarded while it is hidden: its state survives in here.
  // The default color comes from the color picker (set by the template).
  const defaultColor = colorPicker.value
  const savedState = vscode.getState()
  const state = {
    uri: null,
    color: defaultColor,
    isDarkBackground: false,
    scale: 1,
    translateX: 0,
    translateY: 0,
    ...savedState,
    defaultColor
  }
  // A new betterSvg.defaultColor replaces the color picked before it
  if (savedState?.defaultColor !== defaultColor) {
    state.color = defaultColor
  }
  const saveState = () => vscode.setState(state)

  let isPanning = false
  let wasPanning = false
  let panStartX = 0
  let panStartY = 0
  let isAltPressed = false
  let svgFitFrame = null

  // The shadow root keeps the styles of the SVG away from the panel controls
  const svgRoot = svgWrapper.attachShadow({ mode: 'open' })
  const svgStyles = document.createElement('style')
  svgStyles.textContent = `
    svg { max-width: none; max-height: none; display: block; }
    svg:not([fill]) { fill: currentColor; }
  `

  // The color picker only has an effect on elements painted with `currentColor`.
  // Disable it when the current SVG doesn't use currentColor anywhere.
  const updateColorPickerAvailability = (content) => {
    const hasCurrentColor = /currentcolor/i.test(content)
    colorPickerWrapper.classList.toggle('disabled', !hasCurrentColor)
    colorPickerWrapper.setAttribute('aria-disabled', String(!hasCurrentColor))
    colorPickerWrapper.title = hasCurrentColor
      ? 'Change currentColor value'
      : 'This SVG has no currentColor to change'
  }

  // SVG files are untrusted. The CSP already blocks their scripts and requests;
  // this also removes everything that could load, run or navigate somewhere.
  const parseSvg = (content) => {
    const template = document.createElement('template')
    template.innerHTML = content

    for (const element of template.content.querySelectorAll('*')) {
      if (
        /^(script|iframe|frame|object|embed|link|meta|base|form)$/i.test(
          element.localName
        ) ||
        /href$/i.test(element.getAttribute('attributeName') ?? '')
      ) {
        element.remove()
        continue
      }

      // A copy: removing attributes changes the live list
      for (const { name, value } of Array.from(element.attributes)) {
        const isExternalLink =
          /^(xlink:)?href$/i.test(name) && !/^\s*(#|data:image\/)/i.test(value)
        if (/^on/i.test(name) || isExternalLink) {
          element.removeAttribute(name)
        }
      }

      if (element.localName === 'style') {
        // There is no :root inside a shadow tree
        element.textContent = element.textContent.replace(
          /(?<![\w\])-]):root\b/g,
          ':host'
        )
      }
    }

    return template.content
  }

  const getSvgBounds = (svg) => {
    try {
      const bbox = svg.getBBox()
      if (
        Number.isFinite(bbox.x) &&
        Number.isFinite(bbox.y) &&
        (bbox.width > 0 || bbox.height > 0)
      ) {
        return {
          x: bbox.x,
          y: bbox.y,
          width: Math.max(bbox.width, 1),
          height: Math.max(bbox.height, 1)
        }
      }
    } catch {
      // getBBox throws when the SVG is not rendered: use its attributes instead
    }

    const viewBox = svg.viewBox?.baseVal
    if (viewBox && (viewBox.width > 0 || viewBox.height > 0)) {
      return {
        x: viewBox.x,
        y: viewBox.y,
        width: Math.max(viewBox.width, 1),
        height: Math.max(viewBox.height, 1)
      }
    }

    const width = Number.parseFloat(svg.getAttribute('width') ?? '')
    const height = Number.parseFloat(svg.getAttribute('height') ?? '')
    const rect = svg.getBoundingClientRect()
    const fallbackWidth =
      Number.isFinite(width) && width > 0 ? width : rect.width
    const fallbackHeight =
      Number.isFinite(height) && height > 0 ? height : rect.height

    if (
      (Number.isFinite(fallbackWidth) && fallbackWidth > 0) ||
      (Number.isFinite(fallbackHeight) && fallbackHeight > 0)
    ) {
      return {
        x: 0,
        y: 0,
        width: Math.max(fallbackWidth, 1),
        height: Math.max(fallbackHeight, 1)
      }
    }

    return null
  }

  const fitSvgToPreview = () => {
    const svg = svgRoot.querySelector('svg')
    if (!svg) {
      return
    }

    const bounds = getSvgBounds(svg)
    if (!bounds) {
      return
    }

    svg.setAttribute(
      'viewBox',
      `${bounds.x} ${bounds.y} ${bounds.width} ${bounds.height}`
    )
    svg.removeAttribute('width')
    svg.removeAttribute('height')
    svg.style.overflow = 'visible'

    const maxWidth = preview.clientWidth * previewFillRatio
    const maxHeight = preview.clientHeight * previewFillRatio
    if (maxWidth <= 0 || maxHeight <= 0) {
      return
    }

    const aspectRatio = bounds.width / bounds.height
    let targetWidth = maxWidth
    let targetHeight = targetWidth / aspectRatio

    if (!Number.isFinite(targetHeight) || targetHeight > maxHeight) {
      targetHeight = maxHeight
      targetWidth = targetHeight * aspectRatio
    }

    if (!Number.isFinite(targetWidth) || targetWidth > maxWidth) {
      targetWidth = maxWidth
      targetHeight = targetWidth / aspectRatio
    }

    svg.style.width = `${Math.max(Math.round(targetWidth), 1)}px`
    svg.style.height = `${Math.max(Math.round(targetHeight), 1)}px`
  }

  const scheduleSvgFit = () => {
    if (svgFitFrame !== null) {
      return
    }

    svgFitFrame = window.requestAnimationFrame(() => {
      svgFitFrame = null
      fitSvgToPreview()
    })
  }

  const renderSvg = (content) => {
    svgRoot.replaceChildren(svgStyles, parseSvg(content))
    const bytes = new TextEncoder().encode(content).length
    svgSize.textContent = content ? `(${(bytes / 1024).toFixed(1)} KB)` : ''
    updateColorPickerAvailability(content)
    scheduleSvgFit()
  }

  // Editing an SVG keeps its zoom: it is only reset for another SVG
  const showSvg = (uri, content) => {
    renderSvg(content)
    if (uri !== state.uri) {
      state.uri = uri
      resetZoom()
    }
  }

  const setAltPressed = (pressed) => {
    isAltPressed = pressed
    preview.classList.toggle('zoom-out-cursor', pressed)
  }

  const updateTransform = () => {
    const { scale, translateX, translateY } = state
    svgWrapper.style.transform = `translate(${translateX}px, ${translateY}px) scale(${scale})`
    zoomLevel.textContent = `(${Math.round(scale * 100)}%)`
    // Panning saves once it ends, not on every mouse move
    if (!isPanning) saveState()
  }

  const zoomBy = (delta) => {
    state.scale = Math.min(maxScale, Math.max(minScale, state.scale + delta))
    updateTransform()
  }

  const resetZoom = () => {
    state.scale = 1
    state.translateX = 0
    state.translateY = 0
    updateTransform()
  }

  const setColor = (color) => {
    state.color = color
    colorPicker.value = color
    colorSwatch.style.backgroundColor = color
    svgWrapper.style.color = color
    saveState()
  }

  const setDarkBackground = (isDarkBackground) => {
    state.isDarkBackground = isDarkBackground
    preview.classList.toggle('dark-background', isDarkBackground)
    toggleDarkBgWrapper.setAttribute('aria-pressed', String(isDarkBackground))
    saveState()
  }

  colorPickerWrapper.addEventListener('click', () => {
    if (colorPickerWrapper.classList.contains('disabled')) {
      return
    }
    colorPicker.click()
  })

  colorPicker.addEventListener('input', (e) => setColor(e.target.value))

  // Toggle dark background
  toggleDarkBgWrapper.addEventListener('click', () =>
    setDarkBackground(!state.isDarkBackground)
  )

  // Center icon functionality
  centerIconWrapper.addEventListener('click', resetZoom)

  // Optimize functionality
  optimizeWrapper.addEventListener('click', () => {
    vscode.postMessage({
      type: 'optimize'
    })
  })

  // Zoom and pan functionality
  preview.addEventListener('click', (e) => {
    if (wasPanning) return

    if (
      e.target === preview ||
      e.target === svgWrapper ||
      e.target.closest('svg')
    ) {
      // Check both the stored state and the event's altKey: Alt zooms out
      zoomBy(isAltPressed || e.altKey ? -0.2 : 0.5)
    }
  })

  preview.addEventListener(
    'wheel',
    (e) => {
      // Check both the stored state and the event's altKey
      if (isAltPressed || e.altKey) {
        e.preventDefault()
        zoomBy(e.deltaY > 0 ? -0.1 : 0.1)
      }
    },
    { passive: false }
  )

  preview.addEventListener('mousedown', (e) => {
    // Every click starts here: only the one that ends a pan is ignored
    wasPanning = false

    // Only start panning if clicking on the SVG with left button and not on color picker
    if (
      e.button === 0 &&
      state.scale > 1 &&
      !e.target.closest('.preview-header-controls')
    ) {
      isPanning = true
      panStartX = e.clientX - state.translateX
      panStartY = e.clientY - state.translateY
      preview.classList.add('grabbing')
      e.preventDefault()
    }
  })

  window.addEventListener('mousemove', (e) => {
    if (isPanning) {
      wasPanning = true
      state.translateX = e.clientX - panStartX
      state.translateY = e.clientY - panStartY
      updateTransform()
    }

    // Update cursor based on altKey state
    if (e.altKey !== isAltPressed) {
      setAltPressed(e.altKey)
    }
  })

  window.addEventListener('mouseup', () => {
    if (isPanning) {
      isPanning = false
      preview.classList.remove('grabbing')
      saveState()
    }
  })

  // Track Alt key state
  const isAltKey = (e) => e.key === 'Alt' || e.key === 'Option'
  window.addEventListener('keydown', (e) => {
    if (isAltKey(e)) setAltPressed(true)
  })
  window.addEventListener('keyup', (e) => {
    if (isAltKey(e)) setAltPressed(false)
  })

  // Reset Alt state when window loses focus
  window.addEventListener('blur', () => setAltPressed(false))

  if ('ResizeObserver' in window) {
    new ResizeObserver(scheduleSvgFit).observe(preview)
  } else {
    window.addEventListener('resize', scheduleSvgFit)
  }

  // Listen for updates from extension
  window.addEventListener('message', (event) => {
    const message = event.data
    if (message.type === 'update') {
      showSvg(message.uri, message.content)
    } else if (message.type === 'clear') {
      showSvg(null, '')
    }
  })

  // Restore the state of the previous time the webview was shown
  setColor(state.color)
  setDarkBackground(state.isDarkBackground)
  renderSvg('')
  updateTransform()
  vscode.postMessage({ type: 'ready' })
})()
