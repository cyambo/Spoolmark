import assert from 'node:assert/strict'
import {
  clearAllLight,
  clearEdgeBackground,
  downscaledSize,
  inkBounds,
  layoutText,
  RASTER_LONG_SIDE,
  renderTextSticker,
  resizeSvgForRaster,
  svgToPngDataUrl,
  TEXT_FONT_PX,
  TEXT_LONG_SIDE,
  withSvgNamespaces,
  withSvgViewBox,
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

{
  // A ">" in a value doesn't end the tag, and a commented-out root isn't the root.
  const r = resizeSvgForRaster('<!-- <svg width="1" height="9"> --><svg data-a="a>b" viewBox="0 0 100 50"><g/></svg>', 1000)
  assert.ok(r)
  assert.equal(r.height, 500)
  assert.match(r.svg, /^<!-- <svg width="1" height="9"> --><svg [^]* viewBox="0 0 100 50"><g\/><\/svg>$/)
  // A prefixed root is still named so.
  assert.match(resizeSvgForRaster('<svg:svg viewBox="0 0 1 1"></svg:svg>')!.svg, /^<svg:svg /)
}

{
  // Copied from a page: the namespaces a file needs are added, and only if missing.
  const bare = withSvgNamespaces('<svg viewBox="0 0 1 1"><use xlink:href="#a"/></svg>')
  assert.match(bare, /^<svg[^>]* xmlns="http:\/\/www.w3.org\/2000\/svg"/)
  assert.match(bare, /xmlns:xlink="http:\/\/www.w3.org\/1999\/xlink"/)
  assert.equal(withSvgNamespaces(bare), bare)
}

// The box asked for wins over a relative size or a style on the root.
assert.equal(
  withSvgViewBox('<svg width="100%" style="width:9px"><g/></svg>', 1, 2, 30, 40),
  '<svg viewBox="1 2 30 40" height="40" width="30" style="overflow:hidden"><g/></svg>',
)

{
  const data = new Uint8Array(6 * 4 * 4)
  assert.equal(inkBounds(data, 6, 4), null)
  data[(1 * 6 + 2) * 4 + 3] = 9
  data[(3 * 6 + 4) * 4 + 3] = 255
  assert.deepEqual(inkBounds(data, 6, 4), { left: 2, top: 1, right: 5, bottom: 4 })
}

{
  const ink = (width: number, over: object = {}) => ({
    width,
    actualBoundingBoxLeft: 0,
    actualBoundingBoxRight: width,
    actualBoundingBoxAscent: 0,
    actualBoundingBoxDescent: 100,
    ...over,
  })
  // Ordinary letters: the same margin all round, two lines of 1.2 letters.
  const plain = layoutText([ink(300), ink(200)])
  assert.deepEqual([plain.width, plain.height, plain.left, plain.top], [348, Math.ceil(2.4 * TEXT_FONT_PX + 48), 24, 24])
  // Accents and a script's tails that reach past the margin get room.
  const script = layoutText([
    ink(300, { actualBoundingBoxLeft: 40, actualBoundingBoxRight: 350, actualBoundingBoxAscent: 50, actualBoundingBoxDescent: 220 }),
  ])
  assert.ok(script.left >= 40 && script.top >= 50)
  assert.ok(script.width >= script.left + 350 && script.height >= script.top + 220)
  // Very long text is drawn smaller, to a canvas every browser can make.
  const long = layoutText([ink(50_000)])
  assert.equal(long.width, TEXT_LONG_SIDE)
  assert.ok(Math.abs(long.scale - TEXT_LONG_SIDE / 50_048) < 1e-9)
}

// Big photos are scaled to RASTER_LONG_SIDE on upload; small ones are left alone.
assert.deepEqual(downscaledSize(4000, 3000), { width: RASTER_LONG_SIDE, height: 1536 })
assert.deepEqual(downscaledSize(1000, 6000), { width: 341, height: RASTER_LONG_SIDE })
assert.equal(downscaledSize(2048, 1000), null)
assert.equal(downscaledSize(0, 0), null)

{
  // 7×5 logo on white: a red ring (rows 1–3, cols 1–5) with white inside it at (3, 2).
  const W = 7
  const H = 5
  const px = (x: number, y: number) => (y * W + x) * 4
  const make = () => {
    const d = new Uint8ClampedArray(W * H * 4).fill(255)
    for (let y = 1; y <= 3; y++) {
      for (let x = 1; x <= 5; x++) {
        if (x === 3 && y === 2) continue
        d.set([200, 20, 20, 255], px(x, y))
      }
    }
    return d
  }
  const edges = make()
  const cleared = clearEdgeBackground(edges, W, H)
  assert.equal(cleared, W * H - 15, 'every background pixel around the ring')
  assert.equal(edges[px(0, 0) + 3], 0, 'corner background cleared')
  assert.equal(edges[px(3, 2) + 3], 255, 'white enclosed by the ring stays')
  assert.equal(edges[px(1, 1) + 3], 255, 'the ring stays')
  // Nothing light on the edges: nothing changes.
  const full = new Uint8ClampedArray(W * H * 4).fill(255)
  for (let o = 0; o < full.length; o += 4) full.set([10, 10, 10, 255], o)
  full.set([255, 255, 255, 255], px(3, 2))
  assert.equal(clearEdgeBackground(full, W, H), 0)
  // A transparent margin still reaches the white box inside it.
  const margin = make()
  for (let x = 0; x < W; x++) margin[px(x, 0) + 3] = 0
  assert.equal(clearEdgeBackground(margin, W, H), W * H - 15 - W)
  // Drop all white also clears the enclosed white.
  const all = make()
  assert.equal(clearAllLight(all), W * H - 14)
  assert.equal(all[px(3, 2) + 3], 0)
}

console.log('stickerImageOps.test.ts: ok')
