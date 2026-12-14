import * as THREE from 'three'
import type { Sticker } from '../types'
import { foldGuide, guidedOffset, type FoldGuide } from './foldSafeOffset'
import type { ShellChamfer } from './stickerChamferGeometry'
import { RAISE_OVERSHOOT_MM, stickerInsetMm } from './stickerFrame'
import { cellSolid, vertIndex, type ProjectedHit, type ProjectionField } from './stickerProjection'

/**
 * Printed and previewed geometry built from a sticker's projection field:
 * the textured top patch the viewer draws, and the closed shells the
 * exports print, offset off the surface without folding in grooves.
 */

const _offsetAt = { x: 0, y: 0, z: 0 }

/**
 * Push grid vertex `v` (its `hit`) out by `offset` mm: along `along` when
 * given, else along its normal — or, with a fold guide, along the guide's
 * direction and no further than its cap, so grooves don't fold the shell.
 */
function pushOffset(
  positions: number[],
  uvs: number[],
  hit: ProjectedHit,
  offset: number,
  along?: THREE.Vector3 | null,
  guide?: FoldGuide | null,
  v?: number,
) {
  if (along) {
    positions.push(hit.point.x + along.x * offset, hit.point.y + along.y * offset, hit.point.z + along.z * offset)
  } else {
    guidedOffset(hit, v ?? -1, offset, v == null ? null : guide, _offsetAt)
    positions.push(_offsetAt.x, _offsetAt.y, _offsetAt.z)
  }
  uvs.push(hit.u, hit.v)
}

/**
 * The fold guide for a shell whose faces sit between `lowest` and `highest`
 * mm off the surface (per-cell lifts included).
 */
export function shellFoldGuide(field: ProjectionField, lowest: number, highest: number): FoldGuide | null {
  return foldGuide(field, Math.max(0, highest), Math.max(0, -lowest))
}

function liftRange(lifts: ArrayLike<number> | null | undefined): [number, number] {
  let lo = 0
  let hi = 0
  if (lifts) {
    for (let i = 0; i < lifts.length; i++) {
      const l = lifts[i]!
      if (l < lo) lo = l
      if (l > hi) hi = l
    }
  }
  return [lo, hi]
}

/** Fold guide shared by all of a sticker's shells (inner/outer offsets plus their lifts). */
export function stickerFoldGuide(
  field: ProjectionField,
  inner: number,
  outer: number,
  lifts?: ArrayLike<number> | null,
): FoldGuide | null {
  const [lo, hi] = liftRange(lifts)
  return shellFoldGuide(field, Math.min(inner, outer) + lo, Math.max(inner, outer) + hi)
}

function finishGeometry(positions: number[], uvs: number[], indices: number[]): THREE.BufferGeometry | null {
  if (indices.length < 3 || positions.length < 9) return null
  const geometry = new THREE.BufferGeometry()
  geometry.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3))
  geometry.setAttribute('uv', new THREE.Float32BufferAttribute(uvs, 2))
  geometry.setIndex(indices)
  geometry.computeVertexNormals()
  geometry.computeBoundingBox()
  return geometry
}

export type PatchBuildOptions = {
  /**
   * `projector` — offset every vert along projector Z (stable on noisy normals).
   * `normal` — offset along each hit normal (seats better on steep groove walls).
   */
  offsetMode?: 'projector' | 'normal'
  /** Extra outward offset per cell (gridW * gridH, mm): stack lift and wrap laps. */
  cellLift?: Float32Array
  /**
   * Per grid vertex ((gridW + 1) * (gridH + 1), mm): how far the top drops
   * toward the model there — a raise sticker's chamfer (see chamferVertexDrops).
   */
  vertexDrop?: Float32Array
  /**
   * Draw the shell's side walls from the top down to this offset (mm, the
   * shell's inner face), so a thick sticker reads as a solid layer sitting on
   * the model instead of a sheet floating above it. Each cell's lift is added.
   */
  wallBaseOffset?: number
  /** Cells that count as solid for the walls (alpha mask); default all cells. */
  wallMask?: readonly { alpha: number }[]
  /**
   * `normal` mode: keeps grooves from folding the top (see foldSafeOffset).
   * Pass the export's guide so the preview matches the print; by default one
   * is worked out from this patch's own offsets.
   */
  foldGuide?: FoldGuide | null
}

/** Textured surface that sits on the mesh: the top of the printed shell. */
export function buildProjectedPatch(
  field: ProjectionField,
  offset = 0.04,
  mask?: readonly { alpha: number }[],
  options?: PatchBuildOptions,
): THREE.BufferGeometry | null {
  const positions: number[] = []
  const uvs: number[] = []
  const indices: number[] = []
  const cache = new Map<string, number>()
  const mode = options?.offsetMode ?? 'projector'
  // Offset along the projector (not noisy surface normals) so gyri/sulci don't tear
  // the export shell; preview may prefer per-hit normals for seating.
  const along =
    mode === 'projector' && field.projectorZ
      ? new THREE.Vector3(field.projectorZ[0], field.projectorZ[1], field.projectorZ[2]).normalize()
      : null
  let guide: FoldGuide | null = null
  if (!along) {
    if (options?.foldGuide !== undefined) guide = options.foldGuide
    else {
      const [lo, hi] = liftRange(options?.cellLift)
      const base = options?.wallBaseOffset ?? offset
      guide = shellFoldGuide(field, Math.min(offset, base) + lo, Math.max(offset, base) + hi)
    }
  }

  // Cells at different lifts get their own vertices (a step, as in the print).
  const vert = (i: number, j: number, lift: number) => {
    const key = `${i}:${j}:${lift}`
    const existing = cache.get(key)
    if (existing !== undefined) return existing
    const v = vertIndex(field.gridW, i, j)
    const hit = field.hits[v]
    if (!hit) return -1
    const idx = positions.length / 3
    pushOffset(positions, uvs, hit, offset + lift - (options?.vertexDrop?.[v] ?? 0), along, guide, v)
    cache.set(key, idx)
    return idx
  }

  // Exactly the cells the printed shell uses (full quads only). Three-corner
  // edge cells used to get a single triangle here; on steep surfaces those
  // became long spikes and loose slivers that the export never printed.
  const quads: { lift: number; wall: boolean; quad: number[] }[] = []
  const liftOf = (gx: number, gy: number) =>
    Math.round((options?.cellLift?.[gy * field.gridW + gx] ?? 0) * 1000) / 1000
  const wallBase = options?.wallBaseOffset
  const wallMask = options?.wallMask
  const wallSolid = (gx: number, gy: number) =>
    gx >= 0 &&
    gy >= 0 &&
    gx < field.gridW &&
    gy < field.gridH &&
    cellSolid(field, gx, gy, mask) &&
    cellSolid(field, gx, gy, wallMask)
  // Wall corners get their own vertices, textured with the colour at the
  // centre of the cell they bound. Sampling the outline itself (the top's own
  // UVs) read the image's edge, where pixels are often transparent black, and
  // the walls came out as dark, streaky rims.
  const copyVert = (from: number, u: number, v: number) => {
    const idx = positions.length / 3
    positions.push(positions[from * 3], positions[from * 3 + 1], positions[from * 3 + 2])
    uvs.push(u, v)
    return idx
  }
  // Bottom of a wall: the shell's inner face under grid vertex (i, j).
  const baseVert = (i: number, j: number, lift: number, u: number, v: number) => {
    const vi = vertIndex(field.gridW, i, j)
    const hit = field.hits[vi]
    if (!hit) return -1
    const idx = positions.length / 3
    pushOffset(positions, uvs, hit, (wallBase ?? 0) + lift, along, guide, vi)
    uvs[idx * 2] = u
    uvs[idx * 2 + 1] = v
    return idx
  }
  const cellUv = (gx: number, gy: number) => {
    let u = 0
    let v = 0
    for (const [i, j] of [
      [gx, gy],
      [gx + 1, gy],
      [gx, gy + 1],
      [gx + 1, gy + 1],
    ]) {
      const hit = field.hits[vertIndex(field.gridW, i, j)]!
      u += hit.u
      v += hit.v
    }
    return { u: u / 4, v: v / 4 }
  }
  for (let gy = 0; gy < field.gridH; gy++) {
    for (let gx = 0; gx < field.gridW; gx++) {
      if (!cellSolid(field, gx, gy, mask)) continue
      const lift = liftOf(gx, gy)
      const a = vert(gx, gy, lift)
      const b = vert(gx + 1, gy, lift)
      const c = vert(gx + 1, gy + 1, lift)
      const d = vert(gx, gy + 1, lift)
      // CCW from outside so FrontSide faces outward along the normal.
      quads.push({ lift, wall: false, quad: [a, d, c, a, c, b] })
      if (wallBase == null || !wallSolid(gx, gy)) continue
      // Top edges in the top's winding (a→d→c→b), each with the neighbour
      // across it. A wall goes where that neighbour is empty or lower.
      const edges: [number, number, number, number, number, number, number, number][] = [
        [a, gx, gy, d, gx, gy + 1, gx - 1, gy],
        [d, gx, gy + 1, c, gx + 1, gy + 1, gx, gy + 1],
        [c, gx + 1, gy + 1, b, gx + 1, gy, gx + 1, gy],
        [b, gx + 1, gy, a, gx, gy, gx, gy - 1],
      ]
      let uv: { u: number; v: number } | null = null
      for (const [p, pi, pj, q, qi, qj, nx, ny] of edges) {
        if (wallSolid(nx, ny) && liftOf(nx, ny) >= lift) continue
        uv ??= cellUv(gx, gy)
        const pb = baseVert(pi, pj, lift, uv.u, uv.v)
        const qb = baseVert(qi, qj, lift, uv.u, uv.v)
        if (pb < 0 || qb < 0) continue
        const pt = copyVert(p, uv.u, uv.v)
        const qt = copyVert(q, uv.u, uv.v)
        quads.push({ lift, wall: true, quad: [qt, pt, pb, qt, pb, qb] })
      }
    }
  }
  // The hover ghost draws without depth writes (placed stickers get a depth
  // pre-pass), so triangle order decides what it shows: lower lifts first, so
  // a wrap's lap paints over the sheet under it, and within a lift the walls
  // before the top that covers them.
  quads.sort((p, q) => p.lift - q.lift || Number(q.wall) - Number(p.wall))
  for (const { quad } of quads) indices.push(...quad)
  return finishGeometry(positions, uvs, indices)
}

function addWall(
  indices: number[],
  o0: number,
  o1: number,
  i1: number,
  i0: number,
) {
  indices.push(o0, o1, i1, o0, i1, i0)
}

/**
 * Watertight volume between two normal offsets over the masked cells.
 *
 * Every masked region becomes one closed solid. Where two cells touch only at
 * a corner, that corner gets separate vertices per side so the result stays an
 * oriented 2-manifold (no edge shared by four faces).
 */
export function buildProjectedShell(
  field: ProjectionField,
  innerOffset: number,
  outerOffset: number,
  mask?: readonly { alpha: number }[],
  chamfer?: ShellChamfer | null,
  options?: {
    /**
     * Texture the side walls with the colour at the centre of the cell they
     * bound (own vertices, same positions: the shell stays watertight once
     * welded). For textured exports: the shared outline vertices sit on the
     * image's edge, where pixels are often clear or black, and walls came
     * out dark or see-through.
     */
    cellWallUv?: boolean
    /**
     * Keeps grooves from folding the shell (see foldSafeOffset). Every shell
     * of one sticker must share one, so faces between them still meet; by
     * default one is worked out from this shell's own offsets.
     */
    foldGuide?: FoldGuide | null
  },
): THREE.BufferGeometry | null {
  const { gridW, gridH } = field
  const guide =
    options?.foldGuide !== undefined ? options.foldGuide : shellFoldGuide(field, innerOffset, outerOffset)
  const positions: number[] = []
  const uvs: number[] = []
  const indices: number[] = []
  const cache = new Map<string, number>()

  const valid = new Uint8Array(gridW * gridH)
  for (let gy = 0; gy < gridH; gy++) {
    for (let gx = 0; gx < gridW; gx++) {
      if (cellSolid(field, gx, gy, mask)) valid[gy * gridW + gx] = 1
    }
  }
  const isValid = (gx: number, gy: number) =>
    gx >= 0 && gy >= 0 && gx < gridW && gy < gridH && valid[gy * gridW + gx] === 1

  /**
   * Which edge-connected fan around grid vertex (i, j) cell (gx, gy) belongs to.
   * Cells around a vertex in cyclic order: (i-1,j-1) (i,j-1) (i,j) (i-1,j);
   * neighbours in that cycle share an edge.
   */
  const fanId = (i: number, j: number, gx: number, gy: number) => {
    const ring: [number, number][] = [
      [i - 1, j - 1],
      [i, j - 1],
      [i, j],
      [i - 1, j],
    ]
    const on = ring.map(([x, y]) => isValid(x, y))
    if (on.every(Boolean)) return 0
    const k = ring.findIndex(([x, y]) => x === gx && y === gy)
    let id = k
    for (let step = 1; step < 4; step++) {
      const prev = (k - step + 4) % 4
      if (!on[prev]) break
      id = Math.min(id, prev)
    }
    for (let step = 1; step < 4; step++) {
      const next = (k + step) % 4
      if (!on[next]) break
      id = Math.min(id, next)
    }
    return id
  }

  const vert = (i: number, j: number, gx: number, gy: number, which: 'in' | 'out') => {
    const key = `${i}:${j}:${fanId(i, j, gx, gy)}:${which}`
    const existing = cache.get(key)
    if (existing !== undefined) return existing
    const v = vertIndex(gridW, i, j)
    const hit = field.hits[v]!
    const idx = positions.length / 3
    // A chamfer moves one face toward the other at this vertex: the top down
    // (raise) or the floor up (inset). Drops are capped below the depth, so
    // the two faces never meet and the solid stays closed.
    const drop = chamfer?.drop[v] ?? 0
    const offset =
      which === 'out'
        ? outerOffset - (chamfer?.side === 'outer' ? drop : 0)
        : innerOffset + (chamfer?.side === 'inner' ? drop : 0)
    pushOffset(positions, uvs, hit, offset, null, guide, v)
    cache.set(key, idx)
    return idx
  }

  for (let gy = 0; gy < gridH; gy++) {
    for (let gx = 0; gx < gridW; gx++) {
      if (!isValid(gx, gy)) continue
      const oa = vert(gx, gy, gx, gy, 'out')
      const ob = vert(gx + 1, gy, gx, gy, 'out')
      const oc = vert(gx + 1, gy + 1, gx, gy, 'out')
      const od = vert(gx, gy + 1, gx, gy, 'out')
      const ia = vert(gx, gy, gx, gy, 'in')
      const ib = vert(gx + 1, gy, gx, gy, 'in')
      const ic = vert(gx + 1, gy + 1, gx, gy, 'in')
      const id = vert(gx, gy + 1, gx, gy, 'in')

      indices.push(oa, od, oc, oa, oc, ob)
      indices.push(ia, ib, ic, ia, ic, id)

      const wall = (o0: number, o1: number, i1: number, i0: number) => {
        if (!options?.cellWallUv) {
          addWall(indices, o0, o1, i1, i0)
          return
        }
        let u = 0
        let v = 0
        for (const k of [oa, ob, oc, od]) {
          u += uvs[k * 2]!
          v += uvs[k * 2 + 1]!
        }
        const copy = (from: number) => {
          const idx = positions.length / 3
          positions.push(positions[from * 3]!, positions[from * 3 + 1]!, positions[from * 3 + 2]!)
          uvs.push(u / 4, v / 4)
          return idx
        }
        addWall(indices, copy(o0), copy(o1), copy(i1), copy(i0))
      }
      if (!isValid(gx, gy - 1)) wall(oa, ob, ib, ia)
      if (!isValid(gx + 1, gy)) wall(ob, oc, ic, ib)
      if (!isValid(gx, gy + 1)) wall(oc, od, id, ic)
      if (!isValid(gx - 1, gy)) wall(od, oa, ia, id)
    }
  }

  return finishGeometry(positions, uvs, indices)
}

export function shellOffsets(sticker: Pick<Sticker, 'mode' | 'raiseMm' | 'shellMm' | 'insetMm'>) {
  const overshoot = RAISE_OVERSHOOT_MM
  // Sunk into the model; the top sits a hair above the surface so the slicer
  // sees the part reach it (no skin of base left over the pocket).
  if (sticker.mode === 'inset') return { inner: -stickerInsetMm(sticker), outer: 0.02 }
  // On top: sinks a hair into the model so it fuses, stands out by its thickness.
  return { inner: -overshoot, outer: Math.max(0.05, sticker.raiseMm) }
}

/** Thinnest the chamfer leaves a sticker at its very edge (mm). */
