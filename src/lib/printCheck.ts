/**
 * Printability check on a sticker's projection grid: the same cells the
 * preview shows and the export extrudes.
 *
 * - Thin detail: parts of the sticker narrower than one extrusion line (the
 *   nozzle width). A slicer drops or smears them.
 * - Thin gaps: holes and slots in the sticker narrower than a line. They close up.
 * - Thin color areas: a color region narrower than a line,
 *   inside the sticker. It prints in a neighboring color or not at all.
 * - Specks: islands of one color smaller than about two line
 *   widths squared. Too small to print as their color; each one still costs
 *   a tool change on that layer.
 *
 * - Thin wall behind a flush sticker: where the model behind the sunk sticker
 *   is thinner than one line, the pocket cuts through the part or leaves a
 *   skin too thin to print.
 *
 * - Smoothed over a groove (raise) or ridge (flush): the raise is taller than
 *   a groove it crosses is wide (or the flush depth deeper than a ridge), so
 *   the shell would fold through itself there. The shell is smoothed across
 *   it instead, and comes out thinner than set there (see foldSafeOffset).
 *
 * - Shallower than a layer: the sticker's thickness (raise) or flush depth
 *   is under one layer height. A slicer rounds it to no layer or to a whole
 *   one, so the sticker prints thinner or thicker than set, or not at all.
 *
 * - Blend on a steep face: a mixed color (not a pure filament) printed where
 *   the surface is closer to vertical than horizontal. Orca and Bambu print a
 *   mix by alternating filaments layer by layer; on a top face those layers
 *   stack along the line of sight and blend, but on a wall each layer's outer
 *   line is one filament, so the mix shows as fine horizontal stripes.
 *
 * "Narrower than w" is morphological opening with a w × w box: a cell is wide
 * enough when some w × w box that holds it lies wholly inside its region.
 *
 * At cells finer than a line, that also marks the very tip of every sharp
 * corner, and the nook inside one. A print rounds those off and nobody misses
 * them, so they aren't warned about (see dropCornerSlivers).
 */

export const NOZZLE_OPTIONS_MM = [0.2, 0.4, 0.6, 0.8] as const
export const DEFAULT_NOZZLE_MM = 0.4

/** Cell flags in PrintCheck.flags. */
export const FLAG_OK = 0
export const FLAG_THIN = 1
export const FLAG_GAP = 2
export const FLAG_THIN_COLOR = 3
export const FLAG_SPECK = 4
export const FLAG_THIN_WALL = 5
export const FLAG_FOLD = 6
export const FLAG_STEEP_MIX = 7

/**
 * A face counts as steep when it is tilted more than 60° from horizontal:
 * |normal · up| below cos 60°.
 */
export const STEEP_FACE_DOT = 0.5

export type PrintGrid = {
  gridW: number
  gridH: number
  /** Cell size along the sticker's width and height (mm). */
  cellW: number
  cellH: number
  /** Per cell: color region id (≥ 0), or −1 where nothing prints. */
  regions: ArrayLike<number>
  /**
   * Flush stickers: per cell, how thick the model is (mm) straight in from
   * the surface; NaN where it isn't known. With `flushDepthMm` in the options.
   */
  wallMm?: ArrayLike<number>
  /**
   * Per cell: non-zero where the shell was smoothed across a groove (raise)
   * or ridge (flush) and is thinner than set (foldTouchedCells).
   */
  folded?: ArrayLike<number>
  /**
   * Per cell: non-zero where a mixed color prints on a steep face, so the
   * slicer's layer-by-layer blend shows as stripes.
   */
  steepMixed?: ArrayLike<number>
}

export type PrintCheck = {
  nozzleMm: number
  printedCells: number
  thinCells: number
  gapCells: number
  thinColorCells: number
  specks: number
  speckCells: number
  /** Flush: printed cells that leave less than a line of model behind them. */
  thinWallCells: number
  /** Raise / flush: printed cells smoothed over a groove or ridge, thinner than set. */
  foldCells?: number
  /** What `foldCells` smoothed: a raise's top or a flush sticker's floor. */
  foldKind?: 'raise' | 'inset'
  /** Printed cells where a mixed color lies on a steep face (prints as stripes). */
  steepMixCells?: number
  /**
   * Set when the sticker's thickness (raise) or flush depth is under one
   * layer: its depth and the layer height (mm). A whole-sticker warning, so
   * it marks no cells.
   */
  shallow?: { depthMm: number; layerHeightMm: number; kind: 'raise' | 'inset' }
  /** QR code stickers whose squares are too small to print: the warning. */
  qr?: PrintCheckIssue
  /** Per cell, one of the FLAG_* values. */
  flags: Uint8Array
}

/** Box size (in cells) along each axis that spans one line width. */
function boxCells(nozzleMm: number, cellMm: number): number {
  if (!(cellMm > 0)) return 1
  return Math.max(1, Math.ceil(nozzleMm / cellMm - 1e-6))
}

/**
 * Cells of `mask` not covered by any kx × ky box lying wholly in the mask.
 * `outside` is what lies beyond the grid edge (1 = more of the mask), so a
 * region running off the edge isn't called thin there.
 */
export function thinCells(
  mask: Uint8Array,
  w: number,
  h: number,
  kx: number,
  ky: number,
  outside: 0 | 1 = 0,
): Uint8Array {
  const out = new Uint8Array(w * h)
  if (kx <= 1 && ky <= 1) return out
  // Pad by the box size so boxes can start outside the grid.
  const pw = w + 2 * kx
  const ph = h + 2 * ky
  const at = (x: number, y: number) => {
    const gx = x - kx
    const gy = y - ky
    if (gx < 0 || gy < 0 || gx >= w || gy >= h) return outside
    return mask[gy * w + gx]!
  }
  // Summed-area table of the padded mask.
  const sat = new Int32Array((pw + 1) * (ph + 1))
  for (let y = 0; y < ph; y++) {
    let row = 0
    for (let x = 0; x < pw; x++) {
      row += at(x, y)
      sat[(y + 1) * (pw + 1) + x + 1] = sat[y * (pw + 1) + x + 1]! + row
    }
  }
  const sum = (s: Int32Array, sw: number, x0: number, y0: number, x1: number, y1: number) =>
    s[y1 * sw + x1]! - s[y0 * sw + x1]! - s[y1 * sw + x0]! + s[y0 * sw + x0]!
  // full[x, y]: the box with top-left (x, y) is all mask.
  const fw = pw - kx + 1
  const fh = ph - ky + 1
  const fullSat = new Int32Array((fw + 1) * (fh + 1))
  for (let y = 0; y < fh; y++) {
    let row = 0
    for (let x = 0; x < fw; x++) {
      row += sum(sat, pw + 1, x, y, x + kx, y + ky) === kx * ky ? 1 : 0
      fullSat[(y + 1) * (fw + 1) + x + 1] = fullSat[y * (fw + 1) + x + 1]! + row
    }
  }
  for (let gy = 0; gy < h; gy++) {
    for (let gx = 0; gx < w; gx++) {
      const i = gy * w + gx
      if (!mask[i]) continue
      // Boxes holding padded cell (px, py) start in [px − kx + 1, px] × [py − ky + 1, py].
      const px = gx + kx
      const py = gy + ky
      const x0 = Math.max(0, px - kx + 1)
      const y0 = Math.max(0, py - ky + 1)
      const x1 = Math.min(fw, px + 1)
      const y1 = Math.min(fh, py + 1)
      if (sum(fullSat, fw + 1, x0, y0, x1, y1) === 0) out[i] = 1
    }
  }
  return out
}

/**
 * Unmark the slivers in `thin` (thinCells of `mask`) that are only a corner of
 * something wide enough to print: a patch of marked cells that touches the rest
 * of its region, covers less than a line width squared, and is no longer than
 * two lines either way. A thin dot, line or hole that stands alone, and a long
 * hairline off a wide part, stay marked. Returns `thin`, edited in place.
 */
export function dropCornerSlivers(
  thin: Uint8Array,
  mask: Uint8Array,
  w: number,
  h: number,
  kx: number,
  ky: number,
): Uint8Array {
  // A line is kx cells wide and ky tall.
  const maxCells = kx * ky
  const seen = new Uint8Array(w * h)
  const patch: number[] = []
  for (let start = 0; start < w * h; start++) {
    if (!thin[start] || seen[start]) continue
    patch.length = 0
    patch.push(start)
    seen[start] = 1
    let onBody = false
    let x0 = w
    let x1 = 0
    let y0 = h
    let y1 = 0
    // Corner to corner counts, so a diagonal hairline is one patch.
    for (let at = 0; at < patch.length; at++) {
      const i = patch[at]!
      const x = i % w
      const y = (i - x) / w
      x0 = Math.min(x0, x)
      x1 = Math.max(x1, x)
      y0 = Math.min(y0, y)
      y1 = Math.max(y1, y)
      for (let ny = Math.max(0, y - 1); ny <= Math.min(h - 1, y + 1); ny++) {
        for (let nx = Math.max(0, x - 1); nx <= Math.min(w - 1, x + 1); nx++) {
          const j = ny * w + nx
          if (!mask[j]) continue
          if (!thin[j]) onBody = true
          else if (!seen[j]) {
            seen[j] = 1
            patch.push(j)
          }
        }
      }
    }
    if (onBody && patch.length < maxCells && x1 - x0 < 2 * kx && y1 - y0 < 2 * ky) {
      for (const i of patch) thin[i] = 0
    }
  }
  return thin
}

export function checkPrintability(
  grid: PrintGrid,
  nozzleMm: number,
  options: {
    colors: boolean
    flushDepthMm?: number
    foldKind?: 'raise' | 'inset'
    /** The sticker's depth (mm) and the slicer's layer height, to warn when it is under one layer. */
    depthMm?: number
    layerHeightMm?: number
    /**
     * Mark corner slivers too. For Print preview, which shows what is lost
     * rather than what is worth a warning.
     */
    keepSlivers?: boolean
  },
): PrintCheck {
  const { gridW: w, gridH: h, regions } = grid
  const n = w * h
  const flags = new Uint8Array(n)
  const kx = boxCells(nozzleMm, grid.cellW)
  const ky = boxCells(nozzleMm, grid.cellH)

  const printed = new Uint8Array(n)
  let printedCells = 0
  for (let i = 0; i < n; i++) {
    if ((regions[i] ?? -1) >= 0) {
      printed[i] = 1
      printedCells++
    }
  }
  const result: PrintCheck = {
    nozzleMm,
    printedCells,
    thinCells: 0,
    gapCells: 0,
    thinColorCells: 0,
    specks: 0,
    speckCells: 0,
    thinWallCells: 0,
    foldCells: 0,
    foldKind: options.foldKind,
    steepMixCells: 0,
    flags,
  }
  if (!printedCells) return result
  const { depthMm, layerHeightMm } = options
  // Compared with a small margin so a depth equal to the layer height
  // (0.2 at 0.2) isn't flagged by float noise.
  if (depthMm !== undefined && layerHeightMm !== undefined && depthMm < layerHeightMm - 1e-6) {
    result.shallow = { depthMm, layerHeightMm, kind: options.foldKind ?? 'raise' }
  }
  // Marked last, on cells nothing else flags: the export already fixes it,
  // so it only says the sticker is thinner there than set. Steep blends are
  // counted wherever they are, but only marked where nothing else is.
  const markFolds = () => {
    if (grid.folded) {
      for (let i = 0; i < n; i++) {
        if (printed[i] && grid.folded[i] && flags[i] === FLAG_OK) {
          flags[i] = FLAG_FOLD
          result.foldCells!++
        }
      }
    }
    if (grid.steepMixed) {
      for (let i = 0; i < n; i++) {
        if (!printed[i] || !grid.steepMixed[i]) continue
        result.steepMixCells!++
        if (flags[i] === FLAG_OK) flags[i] = FLAG_STEEP_MIX
      }
    }
  }

  // Flush: less than one line of model left behind the pocket. It outranks
  // the other flags: the part itself may not hold together there.
  const depth = options.flushDepthMm
  if (depth != null && grid.wallMm) {
    for (let i = 0; i < n; i++) {
      const wall = grid.wallMm[i] ?? NaN
      if (printed[i] && Number.isFinite(wall) && wall - depth < nozzleMm) {
        flags[i] = FLAG_THIN_WALL
        result.thinWallCells++
      }
    }
  }

  const narrow = (mask: Uint8Array, outside: 0 | 1) => {
    const cells = thinCells(mask, w, h, kx, ky, outside)
    return options.keepSlivers ? cells : dropCornerSlivers(cells, mask, w, h, kx, ky)
  }
  const thin = narrow(printed, 0)
  const empty = new Uint8Array(n)
  for (let i = 0; i < n; i++) empty[i] = printed[i] ? 0 : 1
  const gaps = narrow(empty, 1)
  for (let i = 0; i < n; i++) {
    if (flags[i] !== FLAG_OK) continue
    if (thin[i]) {
      flags[i] = FLAG_THIN
      result.thinCells++
    } else if (gaps[i]) {
      flags[i] = FLAG_GAP
      result.gapCells++
    }
  }

  if (!options.colors) {
    markFolds()
    return result
  }

  // Color regions, one opening each. A region that is only thin where the
  // whole sticker is thin is already flagged.
  const ids = new Set<number>()
  for (let i = 0; i < n; i++) if (printed[i]) ids.add(regions[i]!)
  if (ids.size > 1) {
    const mask = new Uint8Array(n)
    for (const id of ids) {
      for (let i = 0; i < n; i++) mask[i] = regions[i] === id ? 1 : 0
      const t = narrow(mask, 0)
      for (let i = 0; i < n; i++) {
        if (t[i] && flags[i] === FLAG_OK) {
          flags[i] = FLAG_THIN_COLOR
          result.thinColorCells++
        }
      }
    }
  }

  // Specks: 4-connected islands of one color under 2 × nozzle² in area,
  // inside a sticker that has more than one color.
  if (ids.size > 1) {
    const speckArea = 2 * nozzleMm * nozzleMm
    const cellArea = grid.cellW * grid.cellH
    const maxCells = speckArea / cellArea
    const seen = new Uint8Array(n)
    const stack: number[] = []
    const component: number[] = []
    for (let start = 0; start < n; start++) {
      if (!printed[start] || seen[start]) continue
      const id = regions[start]!
      component.length = 0
      stack.push(start)
      seen[start] = 1
      while (stack.length) {
        const i = stack.pop()!
        component.push(i)
        const x = i % w
        const y = (i - x) / w
        const visit = (j: number) => {
          if (!seen[j] && regions[j] === id) {
            seen[j] = 1
            stack.push(j)
          }
        }
        if (x > 0) visit(i - 1)
        if (x < w - 1) visit(i + 1)
        if (y > 0) visit(i - w)
        if (y < h - 1) visit(i + w)
      }
      if (component.length < maxCells) {
        result.specks++
        for (const i of component) {
          if (flags[i] === FLAG_OK || flags[i] === FLAG_THIN_COLOR) {
            if (flags[i] === FLAG_THIN_COLOR) result.thinColorCells--
            flags[i] = FLAG_SPECK
            result.speckCells++
          }
        }
      }
    }
  }

  markFolds()
  return result
}

/** True when the check found anything worth showing. */
export function hasPrintIssues(check: PrintCheck | null | undefined): boolean {
  if (!check) return false
  if (check.shallow || check.qr) return true
  return (
    check.thinCells +
      check.gapCells +
      check.thinColorCells +
      check.speckCells +
      (check.thinWallCells ?? 0) +
      (check.foldCells ?? 0) +
      (check.steepMixCells ?? 0) >
    0
  )
}

function percent(cells: number, of: number): string {
  const p = (100 * cells) / Math.max(1, of)
  return p < 1 ? 'under 1%' : `${Math.round(p)}%`
}

/** One kind of problem: a line to scan, and the full explanation behind it. */
export interface PrintCheckIssue {
  summary: string
  detail: string
}

export function printCheckIssues(check: PrintCheck): PrintCheckIssue[] {
  const line = `${check.nozzleMm} mm`
  const out: PrintCheckIssue[] = []
  const add = (summary: string, detail: string) => out.push({ summary, detail })
  if (check.qr) add(check.qr.summary, check.qr.detail)
  if (check.shallow) {
    const { depthMm, layerHeightMm, kind } = check.shallow
    add(
      `${kind === 'inset' ? 'Flush depth' : 'Thickness'} under one layer`,
      `The ${kind === 'inset' ? 'Flush depth' : 'Thickness'} (${depthMm} mm) is less than one layer (${layerHeightMm} mm). The slicer will round it to no layer or a whole one, so the sticker may print thinner, thicker or not at all. Set it to at least ${layerHeightMm} mm.`,
    )
  }
  if (check.thinWallCells) {
    add(
      'May cut through the part',
      `The model behind the flush sticker is less than a ${line} line thick (${percent(check.thinWallCells, check.printedCells)} of the sticker): it may cut through the part. Use a shallower flush depth, here or on the Flush stickers stacked over it.`,
    )
  }
  if (check.thinCells) {
    add(
      'Detail too thin to print',
      `Detail narrower than a ${line} line (${percent(check.thinCells, check.printedCells)} of the sticker) may not print.`,
    )
  }
  if (check.gapCells) {
    add('Gaps will close up', `Gaps narrower than a ${line} line will close up.`)
  }
  if (check.thinColorCells) {
    add(
      'Thin color areas',
      `Color areas narrower than a ${line} line (${percent(check.thinColorCells, check.printedCells)}) may print in a neighboring color.`,
    )
  }
  if (check.specks) {
    const side = (Math.SQRT2 * check.nozzleMm).toFixed(1)
    add(
      `${check.specks} color speck${check.specks === 1 ? '' : 's'} too small`,
      `${check.specks} color speck${check.specks === 1 ? '' : 's'} smaller than about ${side} × ${side} mm — too small to print as their color.`,
    )
  }
  if (check.foldCells) {
    const share = percent(check.foldCells, check.printedCells)
    add(
      check.foldKind === 'inset' ? 'Shallower over a ridge' : 'Thinner across a groove',
      check.foldKind === 'inset'
        ? `The flush depth is deeper than a ridge under the sticker is wide (${share} of the sticker): the pocket floor is smoothed under the ridge there, so it is shallower than set. Use a smaller Flush depth.`
        : `The sticker is thicker than a groove under it is wide (${share} of the sticker): the top is smoothed across the groove there, so it is thinner than set. Use a smaller Thickness.`,
    )
  }
  if (check.steepMixCells) {
    add(
      'Mixed colors will stripe on steep faces',
      `Mixed colors on a steep face (${percent(check.steepMixCells, check.printedCells)} of the sticker): the slicer blends a mix by alternating filaments layer by layer, so on a wall it prints as fine horizontal stripes rather than an even color. Use fewer Mix colors, pin those colors to a single filament in Colors, or place the sticker on a top face. If the part can print on its side, turn it so the sticker faces up (Auto beside Orientation in the Model panel, or in the slicer): mixes blend evenly there.`,
    )
  }
  return out
}

/** The full explanation of each problem. */
export function describePrintCheck(check: PrintCheck): string[] {
  return printCheckIssues(check).map((issue) => issue.detail)
}

/** Colors used to mark flagged cells in the check image. */
export const FLAG_COLORS: Record<number, [number, number, number]> = {
  [FLAG_THIN]: [230, 40, 40],
  [FLAG_GAP]: [40, 110, 230],
  [FLAG_THIN_COLOR]: [240, 140, 20],
  [FLAG_SPECK]: [200, 30, 200],
  [FLAG_THIN_WALL]: [0, 180, 160],
  [FLAG_FOLD]: [225, 190, 0],
  [FLAG_STEEP_MIX]: [120, 80, 220],
}

/**
 * RGBA pixels (one per cell, top row first) for the check image: printed
 * cells in their color, faded, and flagged cells in their flag color.
 */
export function printCheckPixels(
  check: PrintCheck,
  gridW: number,
  gridH: number,
  cellRgb: (i: number) => [number, number, number] | null,
): Uint8ClampedArray<ArrayBuffer> {
  const px = new Uint8ClampedArray(gridW * gridH * 4)
  for (let i = 0; i < gridW * gridH; i++) {
    const o = i * 4
    const flag = check.flags[i]!
    const mark = FLAG_COLORS[flag]
    if (mark) {
      px[o] = mark[0]
      px[o + 1] = mark[1]
      px[o + 2] = mark[2]
      px[o + 3] = 255
      continue
    }
    const rgb = cellRgb(i)
    if (!rgb) continue
    // Fade OK cells toward white so the marks stand out.
    px[o] = Math.round(rgb[0] * 0.35 + 255 * 0.65)
    px[o + 1] = Math.round(rgb[1] * 0.35 + 255 * 0.65)
    px[o + 2] = Math.round(rgb[2] * 0.35 + 255 * 0.65)
    px[o + 3] = 255
  }
  return px
}

/** Cell problems marked on less of the sticker than this rarely show. */
const SMALL_SHARE = 0.02

/**
 * How much the listed issues matter, in one line: the share of the sticker
 * they are marked on. Null when an issue is about the whole sticker.
 */
export function printCheckExtent(check: PrintCheck): string | null {
  // These can spoil the whole print, however few cells they mark.
  if (check.shallow || check.qr || check.thinWallCells) return null
  let marked = 0
  for (const flag of check.flags) if (flag !== FLAG_OK) marked++
  if (!marked) return null
  const share = marked / Math.max(1, check.printedCells)
  return share < SMALL_SHARE
    ? 'Small: under 2% of the sticker, usually fine to print.'
    : `Affects about ${percent(marked, check.printedCells)} of the sticker.`
}
