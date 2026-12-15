/**
 * Smooth colour edges: where two colours meet in a one-cell staircase, the
 * corner cell of each step is cut along its diagonal and the half on the
 * other colour's side prints in that colour. A 45° staircase becomes a
 * straight diagonal edge, and shallower slopes lose their sharpest corners.
 *
 * Cell corners: a = (gx, gy), b = (gx + 1, gy), c = (gx + 1, gy + 1),
 * d = (gx, gy + 1) (grid y runs down the image).
 * - Diagonal a–c (DIAG_AC): triangle 0 = a b c (top and right edges),
 *   triangle 1 = a c d (bottom and left edges).
 * - Diagonal b–d (DIAG_BD): triangle 0 = a b d (top and left edges),
 *   triangle 1 = b c d (right and bottom edges).
 *
 * The outline is smoothed the same way: a printed cell on a step of the
 * outline leaves out its half on the empty side (cells are only ever taken
 * away from the outline, never added). Square corners stay square: a corner
 * is only cut where the staircase carries on past it (a diagonal neighbour
 * has the cell's own colour), so blocks, pixel art and text keep their
 * corners, and one-cell lines and lone cells are left whole.
 */

export const DIAG_NONE = 0
export const DIAG_AC = 1
export const DIAG_BD = 2

export type CellSplits = {
  /** Per cell: DIAG_NONE, DIAG_AC or DIAG_BD. */
  diag: Uint8Array
  /** Per cell: which triangle (0 or 1) takes another cell's colour. */
  cut: Uint8Array
  /**
   * Per cell: the cell whose colour the cut triangle prints in, CUT_EMPTY
   * when it prints nothing (the outline), or −1 when the cell is whole.
   */
  from: Int32Array
}

/** `from` of a cell whose cut half is left out (a step of the outline). */
export const CUT_EMPTY = -2

/** Which triangle of a cell holds each of its edges, by diagonal. */
export function edgeTriangle(diag: number, edge: 'top' | 'right' | 'bottom' | 'left'): 0 | 1 {
  if (diag === DIAG_BD) return edge === 'top' || edge === 'left' ? 0 : 1
  return edge === 'top' || edge === 'right' ? 0 : 1
}

/** Which triangle a point at (fx, fy) inside a cell (0..1 each, y down) falls in. */
export function triangleAt(diag: number, fx: number, fy: number): 0 | 1 {
  if (diag === DIAG_BD) return fx + fy < 1 ? 0 : 1
  return fx >= fy ? 0 : 1
}

// Each corner: the two neighbours on its side (dx, dy), the two flanking
// diagonal cells the staircase carries on through, and the cut it makes.
const CORNERS: {
  sides: [number, number][]
  opposite: [number, number][]
  flanks: [number, number][]
  diag: number
  cut: 0 | 1
}[] = [
  // top-left
  { sides: [[0, -1], [-1, 0]], opposite: [[1, 0], [0, 1]], flanks: [[1, -1], [-1, 1]], diag: DIAG_BD, cut: 0 },
  // top-right
  { sides: [[0, -1], [1, 0]], opposite: [[-1, 0], [0, 1]], flanks: [[-1, -1], [1, 1]], diag: DIAG_AC, cut: 0 },
  // bottom-right
  { sides: [[0, 1], [1, 0]], opposite: [[-1, 0], [0, -1]], flanks: [[1, -1], [-1, 1]], diag: DIAG_BD, cut: 1 },
  // bottom-left
  { sides: [[0, 1], [-1, 0]], opposite: [[1, 0], [0, -1]], flanks: [[-1, -1], [1, 1]], diag: DIAG_AC, cut: 1 },
]

/**
 * The cuts for a grid of mixes (`mix` per cell, −1 = not printed). Cells only
 * take a colour from neighbours at the same lift, so a cut never reaches
 * across a step in the shell.
 */
export function cellSplits(
  gridW: number,
  gridH: number,
  mix: ArrayLike<number>,
  lifts?: ArrayLike<number> | null,
): CellSplits {
  const n = gridW * gridH
  const diag = new Uint8Array(n)
  const cut = new Uint8Array(n)
  const from = new Int32Array(n).fill(-1)
  const liftKey = (i: number) => (lifts ? Math.round((lifts[i] ?? 0) * 1000) : 0)
  const at = (gx: number, gy: number) =>
    gx >= 0 && gy >= 0 && gx < gridW && gy < gridH ? gy * gridW + gx : -1
  const mixAt = (k: number) => (k < 0 ? -1 : mix[k]!)

  for (let gy = 0; gy < gridH; gy++) {
    for (let gx = 0; gx < gridW; gx++) {
      const i = gy * gridW + gx
      const own = mix[i]!
      if (own < 0) continue
      for (const corner of CORNERS) {
        const s0 = at(gx + corner.sides[0][0], gy + corner.sides[0][1])
        const s1 = at(gx + corner.sides[1][0], gy + corner.sides[1][1])
        const other = mixAt(s0)
        // The same other colour (or empty) on both sides of the corner. Of
        // the two cells either side of a colour step, only one cuts (the
        // higher mix), so the edge comes out straight, not zig-zag; on the
        // outline the printed cell always does.
        if (other === own || mixAt(s1) !== other || own < other) continue
        if (other >= 0 && (liftKey(s0) !== liftKey(i) || liftKey(s1) !== liftKey(i))) continue
        const o0 = mixAt(at(gx + corner.opposite[0][0], gy + corner.opposite[0][1]))
        const o1 = mixAt(at(gx + corner.opposite[1][0], gy + corner.opposite[1][1]))
        if (o0 !== own || o1 !== own) continue
        const f0 = mixAt(at(gx + corner.flanks[0][0], gy + corner.flanks[0][1]))
        const f1 = mixAt(at(gx + corner.flanks[1][0], gy + corner.flanks[1][1]))
        if (f0 !== own && f1 !== own) continue
        diag[i] = corner.diag
        cut[i] = corner.cut
        from[i] = other < 0 ? CUT_EMPTY : s0
        break
      }
    }
  }
  return { diag, cut, from }
}

/** The mix triangle `t` of cell `i` prints in (−1: nothing). */
export function triangleMix(splits: CellSplits | null | undefined, mix: ArrayLike<number>, i: number, t: number): number {
  if (splits && splits.from[i] !== -1 && splits.cut[i] === t) {
    const from = splits.from[i]!
    return from === CUT_EMPTY ? -1 : mix[from]!
  }
  return mix[i]!
}

/**
 * Per triangle (2 * cell + t): 1 where it prints, given which cells print.
 * For the viewer's sticker mesh, which draws every printed half cell.
 */
export function printedTriangles(splits: CellSplits, printed: (i: number) => boolean): Uint8Array {
  const n = splits.diag.length
  const on = new Uint8Array(n * 2)
  for (let i = 0; i < n; i++) {
    if (!printed(i)) continue
    on[i * 2] = 1
    on[i * 2 + 1] = 1
    if (splits.from[i] === CUT_EMPTY) on[i * 2 + splits.cut[i]!] = 0
  }
  return on
}
