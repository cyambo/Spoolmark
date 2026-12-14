import type { Sticker } from '../types'
import { stickerInsetMm } from './stickerFrame'
import { cellSolid, vertIndex, type ProjectionField } from './stickerProjection'

/**
 * Chamfers: an On top sticker's top slopes down to its outline, a Flush
 * pocket narrows toward its floor. Drops per grid vertex come from an exact
 * distance transform to the outline of the printed cells.
 */

export const CHAMFER_MIN_EDGE_MM = 0.05

/** Widest chamfer the UI offers (mm). */
export const MAX_CHAMFER_MM = 3

export type ChamferSpec = {
  /** Width of the bevel band inward from the outline (mm). */
  widthMm: number
  /** Drop at the outline itself (mm): min(width, depth − CHAMFER_MIN_EDGE_MM). */
  edgeDropMm: number
  /** `outer`: the top slopes down (raise). `inner`: the floor slopes up (inset). */
  side: 'outer' | 'inner'
}

/** Per-vertex drops for one sticker's shells, and the face they move. */
export type ShellChamfer = {
  /** (gridW + 1) * (gridH + 1), mm. */
  drop: Float32Array
  side: 'outer' | 'inner'
}

/** Chamfer width (mm), defaulted and clamped. */
export function stickerChamferMm(sticker: { chamferMm?: number }): number {
  const c = sticker.chamferMm
  if (typeof c !== 'number' || !Number.isFinite(c) || c <= 0) return 0
  return Math.min(MAX_CHAMFER_MM, c)
}

/**
 * The chamfer a sticker asks for, or null for square edges: an On top
 * (raise) sticker's top slopes down, a Flush (inset) pocket narrows.
 */
export function stickerChamfer(
  sticker: Pick<Sticker, 'mode' | 'raiseMm' | 'shellMm' | 'insetMm' | 'chamferMm'>,
): ChamferSpec | null {
  const widthMm = stickerChamferMm(sticker)
  if (widthMm <= 0) return null
  let depth: number
  let side: ChamferSpec['side']
  if (sticker.mode === 'inset') {
    depth = stickerInsetMm(sticker)
    side = 'inner'
  } else {
    depth = Math.max(0.05, sticker.raiseMm)
    side = 'outer'
  }
  const edgeDropMm = Math.min(widthMm, depth - CHAMFER_MIN_EDGE_MM)
  if (edgeDropMm <= 1e-4) return null
  return { widthMm, edgeDropMm, side }
}

/**
 * 1D squared Euclidean distance transform (Felzenszwalb & Huttenlocher) of
 * `f[0..n)` sampled every `step` mm: out[q] = min over p of f[p] + ((q − p)·step)².
 * `at` and `cut` are scratch space of at least n and n + 1.
 */
function squaredDistance1d(
  f: Float64Array,
  n: number,
  step: number,
  out: Float64Array,
  at: Int32Array,
  cut: Float64Array,
) {
  const s2 = step * step
  let k = -1
  for (let q = 0; q < n; q++) {
    if (f[q] === Infinity) continue
    // Where parabola q overtakes the last kept one (in sample units).
    let x = -Infinity
    while (k >= 0) {
      const p = at[k]
      x = (f[q] + q * q * s2 - (f[p] + p * p * s2)) / (2 * s2 * (q - p))
      if (x > cut[k]) break
      k--
    }
    k++
    at[k] = q
    cut[k] = k === 0 ? -Infinity : x
  }
  if (k < 0) {
    out.fill(Infinity, 0, n)
    return
  }
  cut[k + 1] = Infinity
  let j = 0
  for (let q = 0; q < n; q++) {
    while (cut[j + 1] < q) j++
    const d = q - at[j]
    out[q] = d * d * s2 + f[at[j]]
  }
}

/**
 * Drop (mm) at every grid vertex for a chamfer around the outline of `solid`
 * (gridW * gridH cells, 1 = printed). The outline is every vertex a printed
 * cell shares with an empty one (or the grid edge); the drop falls linearly
 * from `edgeDropMm` there to 0 at `widthMm` in, measured across the sticker
 * in millimetres. Vertices of no printed cell get 0.
 *
 * Distances are taken across the sticker grid (its own millimetres), so a
 * wrapped sticker bevels along the surface the same as a flat one.
 */
export function chamferVertexDrops(
  field: Pick<ProjectionField, 'gridW' | 'gridH' | 'cellW' | 'cellH'>,
  solid: ArrayLike<number>,
  spec: Pick<ChamferSpec, 'widthMm' | 'edgeDropMm'>,
  /**
   * Drop for vertices of no printed cell: `none` (0, the default — shells
   * never use them) or `edge` (the outline's drop), for the viewer patch,
   * whose transparent cells would otherwise stretch from the foot of the
   * bevel up to full height and smear the image's soft edge.
   */
  outside: 'none' | 'edge' = 'none',
): Float32Array {
  const { gridW, gridH, cellW, cellH } = field
  const cols = gridW + 1
  const rows = gridH + 1
  const drop = new Float32Array(cols * rows)
  if (spec.widthMm <= 0 || spec.edgeDropMm <= 0) return drop

  const cellOn = (gx: number, gy: number) =>
    gx >= 0 && gy >= 0 && gx < gridW && gy < gridH && solid[gy * gridW + gx] === 1
  // 0 = no printed cell here, 1 = interior, 2 = on the outline.
  const kind = new Uint8Array(cols * rows)
  const outline: number[] = []
  for (let j = 0; j < rows; j++) {
    for (let i = 0; i < cols; i++) {
      const a = cellOn(i - 1, j - 1)
      const b = cellOn(i, j - 1)
      const c = cellOn(i, j)
      const d = cellOn(i - 1, j)
      const any = a || b || c || d
      if (!any) continue
      const all = a && b && c && d
      kind[j * cols + i] = all ? 1 : 2
      if (!all) outline.push(i, j)
    }
  }

  // Distance from each vertex to the nearest outline vertex, capped at the
  // chamfer width: everything further in keeps its full height. An exact
  // Euclidean distance transform: its cost does not grow with the width.
  // (Searching a width-sized window round every outline vertex took ~100 ms
  // per chamfer slider step on fine grids with detailed outlines.)
  const width = spec.widthMm
  const cw = Math.max(cellW, 1e-6)
  const ch = Math.max(cellH, 1e-6)
  const sq = new Float64Array(cols * rows).fill(Infinity)
  for (let k = 0; k < outline.length; k += 2) sq[outline[k + 1] * cols + outline[k]] = 0
  const line = new Float64Array(Math.max(cols, rows))
  const out = new Float64Array(Math.max(cols, rows))
  const at = new Int32Array(Math.max(cols, rows))
  const cut = new Float64Array(Math.max(cols, rows) + 1)
  for (let i = 0; i < cols; i++) {
    for (let j = 0; j < rows; j++) line[j] = sq[j * cols + i]
    squaredDistance1d(line, rows, ch, out, at, cut)
    for (let j = 0; j < rows; j++) sq[j * cols + i] = out[j]
  }
  for (let j = 0; j < rows; j++) {
    const row = j * cols
    for (let i = 0; i < cols; i++) line[i] = sq[row + i]
    squaredDistance1d(line, cols, cw, out, at, cut)
    for (let i = 0; i < cols; i++) sq[row + i] = out[i]
  }
  const dist = new Float32Array(cols * rows)
  for (let v = 0; v < dist.length; v++) dist[v] = kind[v] === 1 ? Math.min(width, Math.sqrt(sq[v])) : 0

  for (let v = 0; v < drop.length; v++) {
    if (kind[v] === 0) {
      if (outside === 'edge') drop[v] = spec.edgeDropMm
      continue
    }
    const t = 1 - dist[v] / width
    if (t > 0) drop[v] = spec.edgeDropMm * t
  }
  return drop
}

/**
 * A sticker's chamfer over the cells it prints, or null for square edges.
 * Every shell of the sticker (one per colour) must use this same result, so
 * the walls between colours meet and only the outline is beveled.
 */
export function shellChamferFor(
  field: ProjectionField,
  sticker: Pick<Sticker, 'mode' | 'raiseMm' | 'shellMm' | 'insetMm' | 'chamferMm'>,
  printed: (cell: number) => boolean,
  outside: 'none' | 'edge' = 'none',
): ShellChamfer | null {
  const spec = stickerChamfer(sticker)
  if (!spec) return null
  const { gridW, gridH } = field
  const solid = new Uint8Array(gridW * gridH)
  for (let gy = 0; gy < gridH; gy++) {
    for (let gx = 0; gx < gridW; gx++) {
      const i = gy * gridW + gx
      if (printed(i) && cellSolid(field, gx, gy)) solid[i] = 1
    }
  }
  return { drop: chamferVertexDrops(field, solid, spec, outside), side: spec.side }
}

/**
 * Per cell (gridW * gridH, mm): how far the top of the cell's highest corner
 * sits below the full raise height — what a sticker stacked on it must clear.
 * Null when the chamfer does not lower the top (none, or inset).
 */
export function cellTopDrops(field: ProjectionField, chamfer: ShellChamfer | null): Float32Array | null {
  if (!chamfer || chamfer.side !== 'outer') return null
  const { gridW, gridH } = field
  const out = new Float32Array(gridW * gridH)
  for (let gy = 0; gy < gridH; gy++) {
    for (let gx = 0; gx < gridW; gx++) {
      out[gy * gridW + gx] = Math.min(
        chamfer.drop[vertIndex(gridW, gx, gy)],
        chamfer.drop[vertIndex(gridW, gx + 1, gy)],
        chamfer.drop[vertIndex(gridW, gx + 1, gy + 1)],
        chamfer.drop[vertIndex(gridW, gx, gy + 1)],
      )
    }
  }
  return out
}
