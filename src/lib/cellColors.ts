/**
 * Cell-level clean-up around the color match, on the sticker's projection
 * grid (the cells the preview shows and the export prints):
 *
 * - Smoothing, before the match. Each cell first takes the median of its
 *   pixels, channel by channel: grain inside a cell drops out, and a cell
 *   on a soft (anti-aliased) edge takes the color most of it covers instead
 *   of an in-between one. Then a few passes of an edge-preserving (bilateral)
 *   filter in OKLab average each cell with the neighbors that look like it,
 *   and leave the ones that don't: noise and JPEG blocks flatten into even
 *   areas, while outlines and thin strokes (text, rings) stay as they were.
 *   (A Kuwahara filter was tried first: it flattens photos well but erases
 *   strokes one or two cells wide, such as small lettering.)
 * - Speck clean-up, after the match: islands of one color smaller than a set
 *   area join the neighboring color they share the longest border with.
 *   The same islands the print check calls specks: too small to print as
 *   their color, and each one still costs a tool change.
 * - Halo clean-up, with the speck clean-up: a line one or two cells wide of
 *   a color that lies between the two colors either side of it (what a
 *   soft edge between red and white matches to: a pink seam) takes the
 *   nearer of the two.
 */
import { oklabToRgb, rgbToOklab, type Lab } from './color'

/** Highest Smoothing setting (passes of the edge-preserving filter). */
export const MAX_SMOOTHING = 4

/** A sticker's Smoothing setting, 0 (off) … MAX_SMOOTHING. */
export function stickerSmoothing(sticker: { smoothing?: number }): number {
  const v = sticker.smoothing ?? 0
  return Number.isFinite(v) ? Math.max(0, Math.min(MAX_SMOOTHING, Math.round(v))) : 0
}

/** Highest Remove specks setting (mm²). */
export const MAX_SPECK_MM2 = 2

/** A sticker's Remove specks area (mm²), 0 = off. */
export function stickerSpeckMm2(sticker: { speckMm2?: number }): number {
  const v = sticker.speckMm2 ?? 0
  return Number.isFinite(v) ? Math.max(0, Math.min(MAX_SPECK_MM2, v)) : 0
}

/** The area under which the print check calls an island a speck (mm²). */
export function printCheckSpeckMm2(nozzleMm: number): number {
  return 2 * nozzleMm * nozzleMm
}

/** Neighbor weights for one bilateral pass (3 × 3, center first). */
const NEIGHBOURS: readonly [number, number, number][] = [
  [0, 0, 1],
  [-1, 0, 0.6],
  [1, 0, 0.6],
  [0, -1, 0.6],
  [0, 1, 0.6],
  [-1, -1, 0.35],
  [1, -1, 0.35],
  [-1, 1, 0.35],
  [1, 1, 0.35],
]

/**
 * How different (OKLab ×100) two neighboring cells can be and still count
 * as the same color, at a Smoothing setting. Sensor noise and JPEG blocks
 * sit well under it; the edge between two filaments' colors well over it.
 */
function rangeSigma(smoothing: number): number {
  return 3 + 1.5 * smoothing
}

/**
 * The image's color per cell, RGBA (4 bytes per cell).
 *
 * Off (smoothing 0): the pixel at the cell's center, exactly as the match has
 * always read it. On: the per-channel median of the cell's pixels, then
 * `smoothing` passes of the bilateral filter. Alpha is always the center
 * pixel's, so smoothing never changes which cells print, only their color.
 */
export function cellColors(
  image: { width: number; height: number; data: ArrayLike<number> },
  gridW: number,
  gridH: number,
  smoothing: number,
): Uint8ClampedArray {
  const out = new Uint8ClampedArray(gridW * gridH * 4)
  const { width: w, height: h, data } = image
  const px = (u: number, v: number) => {
    const x = Math.max(0, Math.min(w - 1, Math.round(u * (w - 1))))
    const y = Math.max(0, Math.min(h - 1, Math.round(v * (h - 1))))
    return (y * w + x) * 4
  }
  for (let gy = 0; gy < gridH; gy++) {
    for (let gx = 0; gx < gridW; gx++) {
      const o = px((gx + 0.5) / gridW, (gy + 0.5) / gridH)
      const c = (gy * gridW + gx) * 4
      out[c] = data[o]!
      out[c + 1] = data[o + 1]!
      out[c + 2] = data[o + 2]!
      out[c + 3] = data[o + 3]!
    }
  }
  const passes = Math.max(0, Math.min(MAX_SMOOTHING, Math.round(smoothing)))
  if (passes === 0 || w === 0 || h === 0) return out

  // Median of each cell's opaque pixels, channel by channel (at most 8 × 8
  // samples a cell).
  const n = gridW * gridH
  let L = new Float64Array(n)
  let A = new Float64Array(n)
  let B = new Float64Array(n)
  const has = new Uint8Array(n)
  // Reused for every cell, and sorted as typed arrays: a comparator sort of a
  // fresh array per cell was most of the time Smoothing took. A cell samples
  // under 16 × 16 pixels.
  const rs = new Uint8Array(256)
  const gs = new Uint8Array(256)
  const bs = new Uint8Array(256)
  const median = (v: Uint8Array, count: number) => {
    // Insertion sort: counts are small, and it allocates nothing.
    for (let k = 1; k < count; k++) {
      const value = v[k]!
      let j = k - 1
      while (j >= 0 && v[j]! > value) {
        v[j + 1] = v[j]!
        j--
      }
      v[j + 1] = value
    }
    const m = count >> 1
    return count % 2 ? v[m]! : (v[m - 1]! + v[m]!) / 2
  }
  for (let gy = 0; gy < gridH; gy++) {
    const y0 = Math.floor((gy / gridH) * h)
    const y1 = Math.min(h, Math.max(y0 + 1, Math.floor(((gy + 1) / gridH) * h)))
    const sy = Math.max(1, Math.floor((y1 - y0) / 8))
    for (let gx = 0; gx < gridW; gx++) {
      const i = gy * gridW + gx
      if (out[i * 4 + 3]! < 24) continue
      const x0 = Math.floor((gx / gridW) * w)
      const x1 = Math.min(w, Math.max(x0 + 1, Math.floor(((gx + 1) / gridW) * w)))
      const sx = Math.max(1, Math.floor((x1 - x0) / 8))
      let count = 0
      for (let y = y0; y < y1; y += sy) {
        for (let x = x0; x < x1; x += sx) {
          const o = (y * w + x) * 4
          if (data[o + 3]! < 24) continue
          rs[count] = data[o]!
          gs[count] = data[o + 1]!
          bs[count] = data[o + 2]!
          count++
        }
      }
      const rgb = count
        ? { r: median(rs, count), g: median(gs, count), b: median(bs, count) }
        : { r: out[i * 4]!, g: out[i * 4 + 1]!, b: out[i * 4 + 2]! }
      const lab = rgbToOklab(rgb)
      L[i] = lab.L
      A[i] = lab.a
      B[i] = lab.b
      has[i] = 1
    }
  }

  // Bilateral passes: each cell averages the neighbors that look like it.
  const sigma = rangeSigma(passes)
  const inv = 1 / (2 * sigma * sigma)
  for (let pass = 0; pass < passes; pass++) {
    const nL = new Float64Array(n)
    const nA = new Float64Array(n)
    const nB = new Float64Array(n)
    for (let y = 0; y < gridH; y++) {
      for (let x = 0; x < gridW; x++) {
        const i = y * gridW + x
        if (!has[i]) continue
        let sw = 0
        let sL = 0
        let sA = 0
        let sB = 0
        for (let k = 0; k < NEIGHBOURS.length; k++) {
          const near = NEIGHBOURS[k]!
          const dx = near[0]
          const dy = near[1]
          const ws = near[2]
          const xx = x + dx
          const yy = y + dy
          if (xx < 0 || yy < 0 || xx >= gridW || yy >= gridH) continue
          const j = yy * gridW + xx
          if (!has[j]) continue
          const dL = L[j]! - L[i]!
          const dA = A[j]! - A[i]!
          const dB = B[j]! - B[i]!
          const wt = ws * Math.exp(-(dL * dL + dA * dA + dB * dB) * inv)
          sw += wt
          sL += wt * L[j]!
          sA += wt * A[j]!
          sB += wt * B[j]!
        }
        nL[i] = sL / sw
        nA[i] = sA / sw
        nB[i] = sB / sw
      }
    }
    L = nL
    A = nA
    B = nB
  }

  for (let i = 0; i < n; i++) {
    if (!has[i]) continue
    const rgb = oklabToRgb({ L: L[i]!, a: A[i]!, b: B[i]! })
    out[i * 4] = rgb.r
    out[i * 4 + 1] = rgb.g
    out[i * 4 + 2] = rgb.b
  }
  return out
}

/** Whether a cell may be given a label: false where its shell can't print that mix. */
export type CanTake = (cell: number, label: number) => boolean

/**
 * Merge color islands smaller than `minCells` into a neighbor.
 *
 * `labels`: per cell, the color it prints (≥ 0), or −1 where nothing
 * prints. An island (4-connected cells of one label) under `minCells` takes
 * the label it shares the longest border with; an island with no printed
 * neighbor (a separate bit of the sticker) is left as it is: that is the
 * sticker's shape, not a color speck. Smallest islands go first, and the
 * pass repeats, so a speck inside a speck ends up in the color around both.
 * Only a neighbor every cell of the island `canTake` is a target.
 * Returns a new array; `labels` is not changed.
 */
export function mergeSpecks(
  labels: ArrayLike<number>,
  gridW: number,
  gridH: number,
  minCells: number,
  canTake?: CanTake,
): Int32Array {
  const out = Int32Array.from(labels)
  if (!(minCells > 1)) return out
  const n = gridW * gridH
  const comp = new Int32Array(n)
  for (let pass = 0; pass < 8; pass++) {
    comp.fill(-1)
    const islands: { cells: number[]; label: number }[] = []
    const stack: number[] = []
    for (let start = 0; start < n; start++) {
      const label = out[start]!
      if (label < 0 || comp[start]! >= 0) continue
      const id = islands.length
      const cells: number[] = []
      comp[start] = id
      stack.push(start)
      while (stack.length) {
        const i = stack.pop()!
        cells.push(i)
        const x = i % gridW
        const y = (i - x) / gridW
        const visit = (j: number) => {
          if (comp[j]! < 0 && out[j] === label) {
            comp[j] = id
            stack.push(j)
          }
        }
        if (x > 0) visit(i - 1)
        if (x < gridW - 1) visit(i + 1)
        if (y > 0) visit(i - gridW)
        if (y < gridH - 1) visit(i + gridW)
      }
      islands.push({ cells, label })
    }
    // Only one color left in the sticker: nothing to merge into.
    if (new Set(islands.map((s) => s.label)).size < 2) break

    const small = islands
      .map((s, id) => ({ ...s, id }))
      .filter((s) => s.cells.length < minCells)
      .sort((a, b) => a.cells.length - b.cells.length)
    let changed = false
    for (const island of small) {
      // Earlier merges this pass may have grown it: re-read its label.
      const label = out[island.cells[0]!]!
      if (label !== island.label) continue
      // They may have joined it from outside its cell list too: measure the
      // island as it is now, so a grown one that is big enough stays, and one
      // still too small moves as a whole.
      const cells = [island.cells[0]!]
      const seen = new Set(cells)
      for (let k = 0; k < cells.length && cells.length < minCells; k++) {
        const i = cells[k]!
        const x = i % gridW
        const y = (i - x) / gridW
        const grow = (j: number) => {
          if (out[j] === label && !seen.has(j)) {
            seen.add(j)
            cells.push(j)
          }
        }
        if (x > 0) grow(i - 1)
        if (x < gridW - 1) grow(i + 1)
        if (y > 0) grow(i - gridW)
        if (y < gridH - 1) grow(i + gridW)
      }
      if (cells.length >= minCells) continue
      const border = new Map<number, number>()
      for (const i of cells) {
        const x = i % gridW
        const y = (i - x) / gridW
        const touch = (j: number) => {
          const l = out[j]!
          if (l >= 0 && l !== label) border.set(l, (border.get(l) ?? 0) + 1)
        }
        if (x > 0) touch(i - 1)
        if (x < gridW - 1) touch(i + 1)
        if (y > 0) touch(i - gridW)
        if (y < gridH - 1) touch(i + gridW)
      }
      let target = -1
      let most = 0
      for (const [l, count] of border) {
        if (canTake && !cells.every((i) => canTake(i, l))) continue
        if (count > most || (count === most && l < target)) {
          most = count
          target = l
        }
      }
      if (target < 0) continue
      for (const i of cells) out[i] = target
      changed = true
    }
    if (!changed) break
  }
  return out
}

/** Widest in-between seam (cells) the halo clean-up removes. */
export const HALO_MAX_CELLS = 2

/**
 * Remove halos: cells in a run of at most `maxCells` of one color, across
 * which the color changes from A on one side to B on the other, where the
 * run's color lies between A and B (going through it is hardly longer than
 * going straight from A to B). Each such cell takes A or B, whichever its
 * color is nearer. A thin stroke of its own color (white text on red, a
 * dark outline between two light colors) isn't between its neighbors and
 * stays. `colors`: per label, its printed color in OKLab (×100). A cell
 * that can't take the nearer side takes the other, or else keeps its color.
 */
export function cleanHalos(
  labels: ArrayLike<number>,
  gridW: number,
  gridH: number,
  colours: readonly Lab[],
  maxCells = HALO_MAX_CELLS,
  canTake?: CanTake,
): Int32Array {
  const out = Int32Array.from(labels)
  const d = (p: number, q: number) => {
    const A = colours[p]
    const B = colours[q]
    if (!A || !B) return Infinity
    return Math.hypot(A.L - B.L, A.a - B.a, A.b - B.b)
  }
  for (let y = 0; y < gridH; y++) {
    for (let x = 0; x < gridW; x++) {
      const i = y * gridW + x
      const L = labels[i]!
      if (L < 0) continue
      for (const [dx, dy] of [
        [1, 0],
        [0, 1],
      ] as const) {
        // Walk out both ways along the axis to the first other color.
        const side = (sx: number, sy: number) => {
          let steps = 0
          let xx = x + sx
          let yy = y + sy
          while (xx >= 0 && yy >= 0 && xx < gridW && yy < gridH) {
            const l = labels[yy * gridW + xx]!
            if (l !== L) return { label: l, steps }
            steps++
            if (steps >= maxCells) return null
            xx += sx
            yy += sy
          }
          return null
        }
        const a = side(-dx, -dy)
        const b = side(dx, dy)
        if (!a || !b) continue
        if (1 + a.steps + b.steps > maxCells) continue
        if (a.label < 0 || b.label < 0 || a.label === b.label) continue
        const ab = d(a.label, b.label)
        const al = d(a.label, L)
        const lb = d(L, b.label)
        // A real edge between two distinct colors, with L on the way.
        if (!(ab >= 10) || al >= ab || lb >= ab || al + lb > 1.2 * ab) continue
        const nearA = al < lb || (al === lb && a.steps <= b.steps)
        const sides = nearA ? [a.label, b.label] : [b.label, a.label]
        const to = sides.find((l) => !canTake || canTake(i, l))
        if (to === undefined) continue
        out[i] = to
        break
      }
    }
  }
  return out
}

/**
 * Remove specks and halos from matched labels (see mergeSpecks and
 * cleanHalos): what a sticker's Remove specks setting runs. Halos first, so
 * the bits of seam left behind are merged as specks.
 */
export function cleanLabels(
  labels: ArrayLike<number>,
  grid: { gridW: number; gridH: number; cellW: number; cellH: number },
  speckMm2: number,
  colours: readonly Lab[],
  canTake?: CanTake,
): Int32Array {
  if (!(speckMm2 > 0)) return Int32Array.from(labels)
  const noHalos = cleanHalos(labels, grid.gridW, grid.gridH, colours, HALO_MAX_CELLS, canTake)
  return mergeSpecks(noHalos, grid.gridW, grid.gridH, speckMm2 / (grid.cellW * grid.cellH), canTake)
}

/**
 * Cells to choose a sticker's mixes from: the matched cells themselves (no
 * blending, so a thin outline keeps its color), on an even stride of at most
 * `max` × `max` so huge stickers stay quick.
 */
export function selectionSample(
  cells: Uint8ClampedArray,
  gridW: number,
  gridH: number,
  max = 64,
): Uint8ClampedArray {
  if (gridW <= max && gridH <= max) return cells
  const pick = selectionCells(gridW, gridH, max)
  const out = new Uint8ClampedArray(pick.length * 4)
  pick.forEach((i, k) => out.set(cells.subarray(i * 4, i * 4 + 4), k * 4))
  return out
}

/** The same cells as selectionSample, for one value per cell (blend layers). */
export function selectionSampleValues(
  values: Uint8Array,
  gridW: number,
  gridH: number,
  max = 64,
): Uint8Array {
  if (gridW <= max && gridH <= max) return values
  return Uint8Array.from(selectionCells(gridW, gridH, max), (i) => values[i]!)
}

/** Cell indices selectionSample reads, row by row. */
function selectionCells(gridW: number, gridH: number, max: number): number[] {
  const w = Math.min(gridW, max)
  const h = Math.min(gridH, max)
  const out: number[] = []
  for (let y = 0; y < h; y++) {
    const gy = Math.min(gridH - 1, Math.floor(((y + 0.5) / h) * gridH))
    for (let x = 0; x < w; x++) {
      out.push(gy * gridW + Math.min(gridW - 1, Math.floor(((x + 0.5) / w) * gridW)))
    }
  }
  return out
}
