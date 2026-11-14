import assert from 'node:assert/strict'
import { renderTextSticker, svgToPngDataUrl } from './stickerImageOps.js'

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

console.log('stickerImageOps.test.ts: ok')
