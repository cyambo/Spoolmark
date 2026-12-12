import assert from 'node:assert/strict'
import {
  downscaledSize,
  RASTER_LONG_SIDE,
  renderTextSticker,
  resizeSvgForRaster,
  svgToPngDataUrl,
} from './stickerImageOps.js'

// Node lacks a real canvas Image/DOM for flip/drop; cover text + SVG paths that
// throw without canvas, and the pure validation for empty text.

{
  let threw = false
  try {
    renderTextSticker({ text: '   ' })
  } catch {
    threw = true
  }
  assert.equal(threw, true, 'empty text should throw')
}

{
  // In Node without canvas/document, renderTextSticker may throw — that is OK
  // for this unit environment. When document exists (happy-dom / browser), it works.
  if (typeof document !== 'undefined') {
    const url = renderTextSticker({ text: 'Spool', color: '#112233', bold: true })
    assert.match(url, /^data:image\/png;base64,/)
  }
}

{
  if (typeof document !== 'undefined' && typeof Image !== 'undefined') {
    const svg = '<svg xmlns="http://www.w3.org/2000/svg" width="10" height="10"><rect width="10" height="10" fill="red"/></svg>'
    void svgToPngDataUrl(svg).then((url) => {
      assert.match(url, /^data:image\/png/)
    })
  }
}

{
  // Small icon with a viewBox: scaled up to the long side, viewBox kept.
  const r = resizeSvgForRaster(
    '<svg xmlns="http://www.w3.org/2000/svg" width="24" height="24" viewBox="0 0 24 24"><path stroke-width="2"/></svg>',
    2048,
  )
  assert.ok(r)
  assert.equal(r.width, 2048)
  assert.equal(r.height, 2048)
  assert.match(r.svg, /<svg[^>]* width="2048" height="2048" viewBox="0 0 24 24">/)
  assert.match(r.svg, /stroke-width="2"/, 'child stroke-width untouched')
}

{
  // Size but no viewBox: a viewBox is added so the drawing scales, not crops.
  const r = resizeSvgForRaster(`<?xml version="1.0"?>\n<svg width='100px' height='50px'><rect/></svg>`, 1000)
  assert.ok(r)
  assert.equal(r.width, 1000)
  assert.equal(r.height, 500)
  assert.match(r.svg, /^<\?xml version="1.0"\?>\n<svg viewBox="0 0 100 50" width="1000" height="500">/)
}

{
  // viewBox only (tall): aspect from the viewBox; physical units converted.
  const tall = resizeSvgForRaster('<svg viewBox="0,0,10,40"></svg>', 2048)
  assert.ok(tall)
  assert.equal(tall.width, 512)
  assert.equal(tall.height, 2048)
  const inches = resizeSvgForRaster('<svg width="2in" height="1in"></svg>', 400)
  assert.ok(inches)
  assert.equal(inches.height, 200)
  assert.match(inches.svg, /viewBox="0 0 192 96"/)
}

{
  // Unknown drawing size: left for the browser's default handling.
  assert.equal(resizeSvgForRaster('<svg><rect/></svg>'), null)
  assert.equal(resizeSvgForRaster('<svg width="100%" height="100%"></svg>'), null)
  assert.equal(resizeSvgForRaster('not an svg'), null)
}

// Big photos are scaled to RASTER_LONG_SIDE on upload; small ones are left alone.
assert.deepEqual(downscaledSize(4000, 3000), { width: RASTER_LONG_SIDE, height: 1536 })
assert.deepEqual(downscaledSize(1000, 6000), { width: 341, height: RASTER_LONG_SIDE })
assert.equal(downscaledSize(2048, 1000), null)
assert.equal(downscaledSize(0, 0), null)

console.log('stickerImageOps.test.ts: ok')
