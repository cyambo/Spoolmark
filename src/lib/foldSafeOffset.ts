/**
 * Fold-safe shell offsets.
 *
 * A raised sticker's top is the surface pushed out along each sample's normal.
 * In a groove those normals point at each other, and once the raise is taller
 * than the groove is wide the tops from its two walls pass through each other:
 * the printed solid intersects itself (an "offset swallowtail"). The same
 * happens to a flush sticker's floor under a sharp ridge.
 *
 * This finds the grid edges whose offset copy runs backwards (the fold) and,
 * only around them, blends the offset directions toward their neighbors
 * until nothing folds: the top then runs straight across the groove instead
 * of through itself. Where blending can't clear a fold (a slot much narrower
 * than the raise), those vertices are offset less. Everywhere else the offset
 * is left exactly as it was, so a sticker with no folds is unchanged.
 */
import type { ProjectedHit, ProjectionField } from './stickerProjection'

export type OffsetSide = {
  /** Per grid vertex, xyz: the unit direction to offset along. */
  dir: Float64Array
  /** Per grid vertex: the most this side may offset there (mm); Infinity = no cap. */
  limit: Float64Array
}

export type FoldGuide = {
  /** Positive offsets (a raise's top); null when they don't fold. */
  out: OffsetSide | null
  /** Negative offsets (a flush sticker's floor); null when they don't fold. */
  in: OffsetSide | null
  /**
   * Per grid vertex ((gridW + 1) * (gridH + 1)): 0 = offset as before,
   * 1 = direction turned far enough to thin the shell noticeably, 2 = offset cut short.
   */
  touched: Uint8Array
}

/**
 * An offset edge counts as folded when its run across the offset direction is
 * under this share of the surface edge's (or runs backwards).
 */
const FOLD_MIN = 0.1
/** Direction turned this far from the normal (cos) thins the shell by over ~10%. */
const TURNED_COS = Math.cos((25 * Math.PI) / 180)
/** Widest blend radius (grid steps). */
const MAX_RINGS = 24
const MAX_SHRINK_ROUNDS = 40
const SHRINK = 0.75

const cache = new WeakMap<ProjectionField, Map<string, FoldGuide | null>>()

/**
 * Offset directions and caps for a shell over `field` that reaches
 * `reachOut` mm out of the surface and `reachIn` mm into it (the largest
 * offsets any of its faces use, lifts included). Null when nothing folds.
 * Every shell of one sticker must share one guide, so their faces meet.
 */
export function foldGuide(field: ProjectionField, reachOut: number, reachIn: number): FoldGuide | null {
  const key = `${reachOut.toFixed(4)}:${reachIn.toFixed(4)}`
  let byReach = cache.get(field)
  if (!byReach) {
    byReach = new Map()
    cache.set(field, byReach)
  }
  if (byReach.has(key)) return byReach.get(key)!
  const touched = new Uint8Array((field.gridW + 1) * (field.gridH + 1))
  const out = solveSide(field, reachOut, 1, touched)
  const inner = solveSide(field, reachIn, -1, touched)
  const guide = out || inner ? { out, in: inner, touched } : null
  byReach.set(key, guide)
  return guide
}

/** Where a vertex goes for `offset` (mm), following the guide when it has one. */
export function guidedOffset(
  hit: ProjectedHit,
  v: number,
  offset: number,
  guide: FoldGuide | null | undefined,
  out: { x: number; y: number; z: number },
) {
  const side = guide ? (offset >= 0 ? guide.out : guide.in) : null
  if (!side) {
    out.x = hit.point.x + hit.normal.x * offset
    out.y = hit.point.y + hit.normal.y * offset
    out.z = hit.point.z + hit.normal.z * offset
    return
  }
  const lim = side.limit[v]!
  const o = offset >= 0 ? Math.min(offset, lim) : Math.max(offset, -lim)
  out.x = hit.point.x + side.dir[v * 3]! * o
  out.y = hit.point.y + side.dir[v * 3 + 1]! * o
  out.z = hit.point.z + side.dir[v * 3 + 2]! * o
}

/**
 * Per cell (gridW * gridH): 1 where a corner of the cell was turned or cut
 * short enough to thin the shell there, else 0.
 */
export function foldTouchedCells(field: ProjectionField, guide: FoldGuide | null): Uint8Array {
  const { gridW, gridH } = field
  const cells = new Uint8Array(gridW * gridH)
  if (!guide) return cells
  const t = guide.touched
  const W = gridW + 1
  for (let gy = 0; gy < gridH; gy++) {
    for (let gx = 0; gx < gridW; gx++) {
      const v = gy * W + gx
      if (t[v] || t[v + 1] || t[v + W] || t[v + W + 1]) cells[gy * gridW + gx] = 1
    }
  }
  return cells
}

function solveSide(
  field: ProjectionField,
  reach: number,
  sign: 1 | -1,
  touched: Uint8Array,
): OffsetSide | null {
  if (!(reach > 1e-3)) return null
  const { gridW, gridH, hits } = field
  const W = gridW + 1
  const H = gridH + 1
  const n = W * H
  const dir = new Float64Array(n * 3)
  const limit = new Float64Array(n).fill(Infinity)
  const pt = new Float64Array(n * 3)
  const has = new Uint8Array(n)
  for (let v = 0; v < n; v++) {
    const h = hits[v]
    if (!h) continue
    has[v] = 1
    pt[v * 3] = h.point.x
    pt[v * 3 + 1] = h.point.y
    pt[v * 3 + 2] = h.point.z
    dir[v * 3] = h.normal.x
    dir[v * 3 + 1] = h.normal.y
    dir[v * 3 + 2] = h.normal.z
  }
  const normals = Float64Array.from(dir)
  // Edges longer than this jump between separate pieces of surface; the
  // shell never joins them, so they can't fold.
  // (Cells on a groove wall are joined although their corners are far apart.)
  const maxEdge2 = Math.max(Math.hypot(field.cellW, field.cellH) * 2.8, field.hugging ? 6 : 0) ** 2

  const edgeFolded = (a: number, b: number) => {
    if (!has[a] || !has[b]) return false
    const sx = pt[b * 3]! - pt[a * 3]!
    const sy = pt[b * 3 + 1]! - pt[a * 3 + 1]!
    const sz = pt[b * 3 + 2]! - pt[a * 3 + 2]!
    const s2 = sx * sx + sy * sy + sz * sz
    if (s2 < 1e-12 || s2 > maxEdge2) return false
    const oa = sign * Math.min(reach, limit[a]!)
    const ob = sign * Math.min(reach, limit[b]!)
    if (Math.abs(oa) < 1e-9 && Math.abs(ob) < 1e-9) return false // not offset: can't fold
    let rx = sx + dir[b * 3]! * ob - dir[a * 3]! * oa
    let ry = sy + dir[b * 3 + 1]! * ob - dir[a * 3 + 1]! * oa
    let rz = sz + dir[b * 3 + 2]! * ob - dir[a * 3 + 2]! * oa
    // Compare only the parts across the offset direction: an edge on a groove
    // wall may drop toward the floor and still have run past the other wall.
    let mx = dir[a * 3]! + dir[b * 3]!
    let my = dir[a * 3 + 1]! + dir[b * 3 + 1]!
    let mz = dir[a * 3 + 2]! + dir[b * 3 + 2]!
    const ml = Math.sqrt(mx * mx + my * my + mz * mz)
    if (ml < 1e-6) return true // offsets point straight at each other
    mx /= ml
    my /= ml
    mz /= ml
    const sm = sx * mx + sy * my + sz * mz
    const tx = sx - sm * mx
    const ty = sy - sm * my
    const tz = sz - sm * mz
    const t2 = tx * tx + ty * ty + tz * tz
    // An edge along the offset direction (a cliff) has no "across" to keep.
    if (t2 < 0.05 * s2) return false
    const rm = rx * mx + ry * my + rz * mz
    rx -= rm * mx
    ry -= rm * my
    rz -= rm * mz
    return rx * tx + ry * ty + rz * tz < FOLD_MIN * t2
  }
  /** Vertices at either end of a folded edge (marked in `into`); how many edges fold. */
  const findFolds = (into: Uint8Array | null) => {
    let count = 0
    for (let j = 0; j < H; j++) {
      for (let i = 0; i < W; i++) {
        const v = j * W + i
        if (i + 1 < W && edgeFolded(v, v + 1)) {
          count++
          if (into) into[v] = into[v + 1] = 1
        }
        if (j + 1 < H && edgeFolded(v, v + W)) {
          count++
          if (into) into[v] = into[v + W] = 1
        }
      }
    }
    return count
  }

  const folded = new Uint8Array(n)
  if (findFolds(folded) === 0) return null

  /** Folded edges touching any vertex in `list` (marked in `folded`), each tested once. */
  const inList = new Uint8Array(n)
  const findFoldsNear = (list: Int32Array) => {
    for (const v of list) inList[v] = 1
    let count = 0
    for (const v of list) {
      const i = v % W
      // An edge to a listed vertex is tested from its lower end only.
      if (i + 1 < W && edgeFolded(v, v + 1)) {
        count++
        folded[v] = folded[v + 1] = 1
      }
      if (i > 0 && !inList[v - 1] && edgeFolded(v - 1, v)) {
        count++
        folded[v - 1] = folded[v] = 1
      }
      if (v + W < n && edgeFolded(v, v + W)) {
        count++
        folded[v] = folded[v + W] = 1
      }
      if (v >= W && !inList[v - W] && edgeFolded(v - W, v)) {
        count++
        folded[v - W] = folded[v] = 1
      }
    }
    for (const v of list) inList[v] = 0
    return count
  }

  // Blend each fold's directions toward the average normal around it, over a
  // growing radius (1, 2, 4 … up to two reaches of cells) until it clears. The
  // blend is full within the radius and fades out over as far again, so the
  // band's edge doesn't start a fold of its own.
  const cellMm = Math.max(1e-3, Math.min(field.cellW, field.cellH))
  const maxRadius = Math.max(1, Math.min(MAX_RINGS, Math.ceil((2 * reach) / cellMm)))
  const dist = new Int32Array(n)
  const queue = new Int32Array(n)
  const blurred = new Float64Array(n * 3)
  const rowSum = new Float64Array(n * 3)
  /** Box average of the normals over (2k + 1)² vertices, into `blurred`. */
  const blur = (k: number) => {
    const prefix = new Float64Array((Math.max(W, H) + 1) * 3)
    for (let j = 0; j < H; j++) {
      prefix.fill(0, 0, 3)
      for (let i = 0; i < W; i++) {
        const v = j * W + i
        for (let c = 0; c < 3; c++) prefix[(i + 1) * 3 + c] = prefix[i * 3 + c]! + normals[v * 3 + c]!
      }
      for (let i = 0; i < W; i++) {
        const lo = Math.max(0, i - k)
        const hi = Math.min(W, i + k + 1)
        for (let c = 0; c < 3; c++) rowSum[(j * W + i) * 3 + c] = prefix[hi * 3 + c]! - prefix[lo * 3 + c]!
      }
    }
    for (let i = 0; i < W; i++) {
      prefix.fill(0, 0, 3)
      for (let j = 0; j < H; j++) {
        for (let c = 0; c < 3; c++) prefix[(j + 1) * 3 + c] = prefix[j * 3 + c]! + rowSum[(j * W + i) * 3 + c]!
      }
      for (let j = 0; j < H; j++) {
        const lo = Math.max(0, j - k)
        const hi = Math.min(H, j + k + 1)
        const v = j * W + i
        const x = prefix[hi * 3]! - prefix[lo * 3]!
        const y = prefix[hi * 3 + 1]! - prefix[lo * 3 + 1]!
        const z = prefix[hi * 3 + 2]! - prefix[lo * 3 + 2]!
        const len = Math.sqrt(x * x + y * y + z * z)
        if (len > 1e-9) {
          blurred[v * 3] = x / len
          blurred[v * 3 + 1] = y / len
          blurred[v * 3 + 2] = z / len
        } else {
          blurred[v * 3] = dir[v * 3]!
          blurred[v * 3 + 1] = dir[v * 3 + 1]!
          blurred[v * 3 + 2] = dir[v * 3 + 2]!
        }
      }
    }
  }

  let clear = false
  for (let k = 1; ; k = Math.min(maxRadius, k * 2)) {
    // Vertices within 2k (grid steps) of a fold, and how far.
    dist.fill(-1)
    let len = 0
    for (let v = 0; v < n; v++) {
      if (folded[v] && has[v]) {
        dist[v] = 0
        queue[len++] = v
      }
    }
    for (let q = 0; q < len; q++) {
      const v = queue[q]!
      const d = dist[v]! + 1
      if (d > 2 * k) continue
      const i = v % W
      let u = v - 1
      if (i > 0 && dist[u]! < 0 && has[u]) {
        dist[u] = d
        queue[len++] = u
      }
      u = v + 1
      if (i + 1 < W && dist[u]! < 0 && has[u]) {
        dist[u] = d
        queue[len++] = u
      }
      u = v - W
      if (u >= 0 && dist[u]! < 0 && has[u]) {
        dist[u] = d
        queue[len++] = u
      }
      u = v + W
      if (u < n && dist[u]! < 0 && has[u]) {
        dist[u] = d
        queue[len++] = u
      }
    }
    const list = queue.subarray(0, len)
    blur(k)
    for (const v of list) {
      const d = dist[v]!
      const w = d <= k ? 1 : 1 - (d - k) / (k + 1)
      const x = dir[v * 3]! + (blurred[v * 3]! - dir[v * 3]!) * w
      const y = dir[v * 3 + 1]! + (blurred[v * 3 + 1]! - dir[v * 3 + 1]!) * w
      const z = dir[v * 3 + 2]! + (blurred[v * 3 + 2]! - dir[v * 3 + 2]!) * w
      const len = Math.sqrt(x * x + y * y + z * z)
      if (len < 1e-9) continue
      dir[v * 3] = x / len
      dir[v * 3 + 1] = y / len
      dir[v * 3 + 2] = z / len
    }
    folded.fill(0)
    if (findFoldsNear(Int32Array.from(list)) === 0) {
      clear = true
      break
    }
    if (k >= maxRadius) break
  }

  // Still folded (a slot far narrower than the reach): offset less there.
  // Only vertices that fold, and so only edges near them, change from here.
  const near = (): Int32Array => {
    const list: number[] = []
    for (let v = 0; v < n; v++) if (folded[v]) list.push(v)
    return Int32Array.from(list)
  }
  for (let round = 0; !clear && round <= MAX_SHRINK_ROUNDS; round++) {
    const list = near()
    if (!list.length) break
    // Last resort: no offset at all where it still folds (it can't, then).
    const scale = round === MAX_SHRINK_ROUNDS ? 0 : SHRINK
    for (const v of list) limit[v] = Math.min(reach, limit[v]!) * scale
    folded.fill(0)
    findFoldsNear(list)
  }

  for (let v = 0; v < n; v++) {
    const h = hits[v]
    if (!h) continue
    if (limit[v]! < reach * 0.9) touched[v] = 2
    else if (
      !touched[v] &&
      dir[v * 3]! * h.normal.x + dir[v * 3 + 1]! * h.normal.y + dir[v * 3 + 2]! * h.normal.z < TURNED_COS
    ) {
      touched[v] = 1
    }
  }
  return { dir, limit }
}
