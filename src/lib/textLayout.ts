/** The part of a canvas `TextMetrics` the layout reads, measured left aligned from the 'top' baseline. */
export interface LineMetrics {
  width: number
  actualBoundingBoxLeft: number
  actualBoundingBoxRight: number
  actualBoundingBoxAscent: number
  actualBoundingBoxDescent: number
}

/**
 * Size the canvas of a text sticker and place its text so the drawn letters
 * sit in the middle. A font's line box leaves more room below most letters
 * than above them (for descenders), so text drawn from the box's corner
 * prints off the sticker's center.
 *
 * The canvas keeps the size of the line box, which does not depend on which
 * letters were typed, so letters keep their height when the text changes. It
 * only grows for glyphs that would not fit.
 */
export function layoutText(lines: LineMetrics[], lineHeight: number, padding: number) {
  let left = Infinity
  let right = -Infinity
  let top = Infinity
  let bottom = -Infinity
  let advance = 0
  lines.forEach((m, i) => {
    advance = Math.max(advance, m.width)
    // A blank line draws nothing, so it has no say in where the letters are.
    if (m.actualBoundingBoxRight + m.actualBoundingBoxLeft <= 0) return
    left = Math.min(left, -m.actualBoundingBoxLeft)
    right = Math.max(right, m.actualBoundingBoxRight)
    top = Math.min(top, i * lineHeight - m.actualBoundingBoxAscent)
    bottom = Math.max(bottom, i * lineHeight + m.actualBoundingBoxDescent)
  })
  if (left > right) left = right = top = bottom = 0
  const width = Math.ceil(Math.max(advance, right - left) + padding * 2)
  const height = Math.ceil(Math.max(lines.length * lineHeight, bottom - top) + padding * 2)
  return {
    width,
    height,
    /** Where to draw the first line. */
    x: (width - left - right) / 2,
    y: (height - top - bottom) / 2,
  }
}
