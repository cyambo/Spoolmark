/** The part of a canvas `TextMetrics` the layout reads, measured left aligned from the 'top' baseline. */
export interface LineMetrics {
  width: number
  actualBoundingBoxLeft: number
  actualBoundingBoxRight: number
  actualBoundingBoxAscent: number
  actualBoundingBoxDescent: number
}

/** Longest side (px) of a text image: browsers can't make a canvas of any size. */
export const TEXT_LONG_SIDE = 8192

export type TextAlign = 'left' | 'center' | 'right'

const ALIGN_SHARE: Record<TextAlign, number> = { left: 0, center: 0.5, right: 1 }

/**
 * The metrics of a line set with extra space between its letters, from each
 * letter's own metrics. Letters are placed one by one, `spacing` apart.
 */
export function spacedLine(letters: LineMetrics[], spacing: number) {
  const starts: number[] = []
  let pen = 0
  let left = 0
  let right = 0
  let ascent = 0
  let descent = 0
  letters.forEach((m, i) => {
    starts.push(pen)
    const l = pen - m.actualBoundingBoxLeft
    const r = pen + m.actualBoundingBoxRight
    left = i === 0 ? l : Math.min(left, l)
    right = i === 0 ? r : Math.max(right, r)
    ascent = i === 0 ? m.actualBoundingBoxAscent : Math.max(ascent, m.actualBoundingBoxAscent)
    descent = i === 0 ? m.actualBoundingBoxDescent : Math.max(descent, m.actualBoundingBoxDescent)
    pen += m.width + (i < letters.length - 1 ? spacing : 0)
  })
  return {
    starts,
    metrics: {
      width: Math.max(0, pen),
      actualBoundingBoxLeft: -left,
      actualBoundingBoxRight: right,
      actualBoundingBoxAscent: ascent,
      actualBoundingBoxDescent: descent,
    } satisfies LineMetrics,
  }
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
 *
 * Sizes and positions are in the font's pixels. Text too long for one canvas
 * is drawn `scale` times smaller, and `width` and `height` are of that image.
 */
export function layoutText(
  lines: LineMetrics[],
  lineHeight: number,
  padding: number,
  align: TextAlign = 'left',
) {
  const advance = lines.reduce((a, m) => Math.max(a, m.width), 0)
  /** How far each line starts right of the widest one's start. */
  const offsets = lines.map((m) => (advance - m.width) * ALIGN_SHARE[align])
  let left = Infinity
  let right = -Infinity
  let top = Infinity
  let bottom = -Infinity
  lines.forEach((m, i) => {
    // A blank line draws nothing, so it has no say in where the letters are.
    if (m.actualBoundingBoxRight + m.actualBoundingBoxLeft <= 0) return
    left = Math.min(left, offsets[i]! - m.actualBoundingBoxLeft)
    right = Math.max(right, offsets[i]! + m.actualBoundingBoxRight)
    top = Math.min(top, i * lineHeight - m.actualBoundingBoxAscent)
    bottom = Math.max(bottom, i * lineHeight + m.actualBoundingBoxDescent)
  })
  if (left > right) left = right = top = bottom = 0
  const width = Math.ceil(Math.max(advance, right - left) + padding * 2)
  const height = Math.ceil(Math.max(lines.length * lineHeight, bottom - top) + padding * 2)
  const scale = Math.min(1, TEXT_LONG_SIDE / Math.max(width, height))
  return {
    width: Math.ceil(width * scale),
    height: Math.ceil(height * scale),
    scale,
    /** Where to draw the first line. */
    x: (width - left - right) / 2,
    y: (height - top - bottom) / 2,
    offsets,
  }
}

/**
 * How much taller a text sticker gets when it is redrawn, so its letters keep
 * their size on the model: each image's height counted in letter sizes.
 */
export function redrawnHeightScale(old: { height: number; fontPx: number }, next: { height: number; fontPx: number }) {
  return next.height / next.fontPx / (old.height / old.fontPx)
}
