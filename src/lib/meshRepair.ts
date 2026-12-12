import * as THREE from 'three'

/**
 * Light, conservative repair for an uploaded model, run once at load so the
 * preview, Wrap and every export see the same cleaned mesh:
 *
 * 1. Weld vertices that sit within a tiny distance of each other (closes
 *    hairline cracks; STL triangles share no vertices at all).
 * 2. Drop triangles that collapse to a line or point after welding, and
 *    duplicate triangles (a back-to-back pair is an internal wall: both go).
 * 3. Make each connected piece face one way: triangles that disagree with
 *    the majority of their piece are flipped.
 * 4. Close small, simple holes (one clean loop of open edges).
 * 5. If the whole model is inside out, turn it right way out.
 *
 * It deliberately does not touch self-intersections or edges shared by three
 * or more faces; those are left for the slicer (or a dedicated mesh tool).
 */

export type MeshRepairReport = {
  /** Collapsed and duplicate triangles removed. */
  removedTriangles: number
  /** Triangles whose winding was reversed. */
  flippedTriangles: number
  /** The whole model was inside out and was turned right way out. */
  turnedOutsideIn: boolean
  holesFilled: number
  /** Open edges still left (holes too big or too tangled to fill). */
  openEdgesLeft: number
  /** Edges shared by three or more triangles (not repaired). */
  nonManifoldEdges: number
}

export type MeshRepairOptions = {
  /** Weld distance in model units (mm). Default: min(1 µm, 1e-5 × bbox diagonal). */
  tolerance?: number
  /** Largest hole (in edges) that is filled. Default 256. */
  maxHoleEdges?: number
}

export type MeshRepairResult = {
  /** Repaired non-indexed geometry (positions only), or null when nothing needed fixing. */
  geometry: THREE.BufferGeometry | null
  report: MeshRepairReport
}

/** Open-addressing table keyed by up to three ints; returns a dense id per key. */
class TupleTable {
  private keys: Int32Array
  private ids: Int32Array
  private mask: number
  size = 0

  constructor(capacity: number) {
    let n = 16
    while (n < capacity * 2) n <<= 1
    this.keys = new Int32Array(n * 3)
    this.ids = new Int32Array(n).fill(-1)
    this.mask = n - 1
  }

  /** Id for (a, b, c) without inserting, or -1. */
  find(a: number, b: number, c: number): number {
    let h =
      (Math.imul(a, 73856093) ^ Math.imul(b, 19349663) ^ Math.imul(c, 83492791)) & this.mask
    for (;;) {
      const id = this.ids[h]
      if (id < 0) return -1
      if (this.keys[h * 3] === a && this.keys[h * 3 + 1] === b && this.keys[h * 3 + 2] === c) {
        return id
      }
      h = (h + 1) & this.mask
    }
  }

  /** Id for (a, b, c); `isNew` is set when the key was just inserted. */
  idOf(a: number, b: number, c: number, out: { isNew: boolean }): number {
    let h =
      (Math.imul(a, 73856093) ^ Math.imul(b, 19349663) ^ Math.imul(c, 83492791)) & this.mask
    for (;;) {
      const id = this.ids[h]
      if (id < 0) {
        this.ids[h] = this.size
        this.keys[h * 3] = a
        this.keys[h * 3 + 1] = b
        this.keys[h * 3 + 2] = c
        out.isNew = true
        return this.size++
      }
      if (this.keys[h * 3] === a && this.keys[h * 3 + 1] === b && this.keys[h * 3 + 2] === c) {
        out.isNew = false
        return id
      }
      h = (h + 1) & this.mask
    }
  }
}

function emptyReport(): MeshRepairReport {
  return {
    removedTriangles: 0,
    flippedTriangles: 0,
    turnedOutsideIn: false,
    holesFilled: 0,
    openEdgesLeft: 0,
    nonManifoldEdges: 0,
  }
}

export function repairMesh(
  geometry: THREE.BufferGeometry,
  options: MeshRepairOptions = {},
): MeshRepairResult {
  const report = emptyReport()
  const pos = geometry.getAttribute('position')
  const index = geometry.getIndex()
  const triCount = Math.floor((index ? index.count : pos?.count ?? 0) / 3)
  if (!pos || triCount === 0) return { geometry: null, report }
  const vertCount = pos.count

  // ── 1. Weld ────────────────────────────────────────────────────────────
  if (!geometry.boundingBox) geometry.computeBoundingBox()
  const diag = geometry.boundingBox!.getSize(new THREE.Vector3()).length()
  const tol = options.tolerance ?? Math.max(Math.min(1e-3, diag * 1e-5), 1e-9)
  const tol2 = tol * tol
  const inv = 1 / tol

  const repX: number[] = []
  const repY: number[] = []
  const repZ: number[] = []
  const repNext: number[] = []
  const cells = new TupleTable(vertCount)
  const cellHead = new Int32Array(Math.max(16, vertCount)).fill(-1)
  const weld = new Int32Array(vertCount)
  const flag = { isNew: false }
  let moved = false

  for (let v = 0; v < vertCount; v++) {
    const x = pos.getX(v)
    const y = pos.getY(v)
    const z = pos.getZ(v)
    const cx = Math.floor(x * inv)
    const cy = Math.floor(y * inv)
    const cz = Math.floor(z * inv)
    let found = -1
    for (let dx = -1; dx <= 1 && found < 0; dx++) {
      for (let dy = -1; dy <= 1 && found < 0; dy++) {
        for (let dz = -1; dz <= 1 && found < 0; dz++) {
          const cell = cells.find(cx + dx, cy + dy, cz + dz)
          if (cell < 0) continue
          for (let r = cellHead[cell]; r >= 0; r = repNext[r]) {
            const ex = repX[r] - x
            const ey = repY[r] - y
            const ez = repZ[r] - z
            if (ex * ex + ey * ey + ez * ez <= tol2) {
              found = r
              break
            }
          }
        }
      }
    }
    if (found < 0) {
      found = repX.length
      const cell = cells.idOf(cx, cy, cz, flag)
      repX.push(x)
      repY.push(y)
      repZ.push(z)
      repNext.push(cellHead[cell])
      cellHead[cell] = found
    } else if (repX[found] !== x || repY[found] !== y || repZ[found] !== z) {
      moved = true
    }
    weld[v] = found
  }

  // Triangle corners as welded vertex ids.
  const tv = new Int32Array(triCount * 3)
  for (let i = 0; i < triCount * 3; i++) tv[i] = weld[index ? index.getX(i) : i]

  // ── 2. Collapsed and duplicate triangles ───────────────────────────────
  const keep = new Uint8Array(triCount)
  const groups = new TupleTable(triCount)
  const groupNet: number[] = []
  const groupFirstPos: number[] = []
  const groupFirstNeg: number[] = []
  const triGroup = new Int32Array(triCount).fill(-1)
  const triSign = new Int8Array(triCount)
  for (let f = 0; f < triCount; f++) {
    const a = tv[f * 3]
    const b = tv[f * 3 + 1]
    const c = tv[f * 3 + 2]
    if (a === b || b === c || c === a) {
      report.removedTriangles++
      continue
    }
    // Rotate so the smallest id leads; the order of the other two is the winding.
    let p: number, q: number, m: number
    if (a < b && a < c) [m, p, q] = [a, b, c]
    else if (b < c) [m, p, q] = [b, c, a]
    else [m, p, q] = [c, a, b]
    const sign = p < q ? 1 : -1
    const g = groups.idOf(m, Math.min(p, q), Math.max(p, q), flag)
    if (flag.isNew) {
      groupNet.push(0)
      groupFirstPos.push(-1)
      groupFirstNeg.push(-1)
    }
    groupNet[g] += sign
    if (sign > 0 && groupFirstPos[g] < 0) groupFirstPos[g] = f
    if (sign < 0 && groupFirstNeg[g] < 0) groupFirstNeg[g] = f
    triGroup[f] = g
    triSign[f] = sign
  }
  for (let f = 0; f < triCount; f++) {
    const g = triGroup[f]
    if (g < 0) continue
    const net = groupNet[g]
    const keeper = net > 0 ? groupFirstPos[g] : net < 0 ? groupFirstNeg[g] : -1
    if (keeper === f) keep[f] = 1
    else report.removedTriangles++
  }

  // ── 3. Edge adjacency and consistent winding ───────────────────────────
  const edges = new TupleTable(triCount * 3)
  const edgeCount: number[] = []
  const edgeFaces: number[] = [] // first two faces per edge
  const faceEdge = new Int32Array(triCount * 3).fill(-1)
  for (let f = 0; f < triCount; f++) {
    if (!keep[f]) continue
    for (let k = 0; k < 3; k++) {
      const a = tv[f * 3 + k]
      const b = tv[f * 3 + ((k + 1) % 3)]
      const e = edges.idOf(Math.min(a, b), Math.max(a, b), 0, flag)
      if (flag.isNew) {
        edgeCount.push(0)
        edgeFaces.push(-1, -1)
      }
      if (edgeCount[e] < 2) edgeFaces[e * 2 + edgeCount[e]] = f
      edgeCount[e]++
      faceEdge[f * 3 + k] = e
    }
  }

  /** 1 when face f runs edge slot k from the lower vertex id to the higher. */
  const forward = (f: number, k: number) => (tv[f * 3 + k] < tv[f * 3 + ((k + 1) % 3)] ? 1 : 0)
  const area = (f: number) => {
    const a = tv[f * 3]
    const b = tv[f * 3 + 1]
    const c = tv[f * 3 + 2]
    const ux = repX[b] - repX[a]
    const uy = repY[b] - repY[a]
    const uz = repZ[b] - repZ[a]
    const wx = repX[c] - repX[a]
    const wy = repY[c] - repY[a]
    const wz = repZ[c] - repZ[a]
    const nx = uy * wz - uz * wy
    const ny = uz * wx - ux * wz
    const nz = ux * wy - uy * wx
    return Math.sqrt(nx * nx + ny * ny + nz * nz)
  }

  const flip = new Uint8Array(triCount)
  const seen = new Uint8Array(triCount)
  const queue = new Int32Array(triCount)
  for (let seed = 0; seed < triCount; seed++) {
    if (!keep[seed] || seen[seed]) continue
    let head = 0
    let tail = 0
    queue[tail++] = seed
    seen[seed] = 1
    while (head < tail) {
      const f = queue[head++]
      for (let k = 0; k < 3; k++) {
        const e = faceEdge[f * 3 + k]
        if (edgeCount[e] !== 2) continue // open or non-manifold: don't walk
        const g = edgeFaces[e * 2] === f ? edgeFaces[e * 2 + 1] : edgeFaces[e * 2]
        if (seen[g]) continue
        let kg = 0
        while (faceEdge[g * 3 + kg] !== e) kg++
        // Neighbours must run their shared edge in opposite directions.
        flip[g] = forward(g, kg) ^ (forward(f, k) ^ flip[f]) ^ 1
        seen[g] = 1
        queue[tail++] = g
      }
    }
    // Keep whichever winding most of the piece (by area) already had.
    let flippedArea = 0
    let keptArea = 0
    for (let i = 0; i < tail; i++) {
      const f = queue[i]
      if (flip[f]) flippedArea += area(f)
      else keptArea += area(f)
    }
    if (flippedArea > keptArea) for (let i = 0; i < tail; i++) flip[queue[i]] ^= 1
  }
  for (let f = 0; f < triCount; f++) {
    if (!keep[f] || !flip[f]) continue
    const t = tv[f * 3 + 1]
    tv[f * 3 + 1] = tv[f * 3 + 2]
    tv[f * 3 + 2] = t
    report.flippedTriangles++
  }

  // ── 4. Holes ───────────────────────────────────────────────────────────
  const maxHoleEdges = options.maxHoleEdges ?? 256
  // Boundary edges, reversed: the hole runs the other way round its rim.
  const holeFrom: number[] = []
  const holeTo: number[] = []
  const repCount = repX.length
  const outCount = new Int32Array(repCount)
  const inCount = new Int32Array(repCount)
  const outEdge = new Int32Array(repCount).fill(-1)
  for (let f = 0; f < triCount; f++) {
    if (!keep[f]) continue
    for (let k = 0; k < 3; k++) {
      const e = faceEdge[f * 3 + k]
      if (edgeCount[e] !== 1) continue
      const from = tv[f * 3 + ((k + 1) % 3)]
      const to = tv[f * 3 + k]
      outEdge[from] = holeFrom.length
      holeFrom.push(from)
      holeTo.push(to)
      outCount[from]++
      inCount[to]++
    }
  }
  for (let e = 0; e < edgeCount.length; e++) if (edgeCount[e] > 2) report.nonManifoldEdges++

  const fills: number[] = [] // triangles as rep ids
  const used = new Uint8Array(holeFrom.length)
  const loop: number[] = []
  for (let start = 0; start < holeFrom.length; start++) {
    if (used[start]) continue
    loop.length = 0
    let ok = true
    let e = start
    while (!used[e]) {
      used[e] = 1
      const v = holeFrom[e]
      // A vertex where two holes pinch together has no single next edge.
      if (outCount[v] !== 1 || inCount[v] !== 1) ok = false
      loop.push(v)
      const to = holeTo[e]
      if (outCount[to] !== 1) {
        ok = false
        break
      }
      e = outEdge[to]
    }
    if (e !== start) ok = false
    if (!ok || loop.length < 3 || loop.length > maxHoleEdges) {
      report.openEdgesLeft += loop.length
      continue
    }
    if (loop.length === 3) {
      fills.push(loop[0], loop[1], loop[2])
    } else {
      // Fan from the rim's centroid: robust for the small, near-flat holes
      // this is meant for, and always closes the loop.
      let sx = 0
      let sy = 0
      let sz = 0
      for (const v of loop) {
        sx += repX[v]
        sy += repY[v]
        sz += repZ[v]
      }
      const c = repX.length
      repX.push(sx / loop.length)
      repY.push(sy / loop.length)
      repZ.push(sz / loop.length)
      for (let i = 0; i < loop.length; i++) fills.push(loop[i], loop[(i + 1) % loop.length], c)
    }
    report.holesFilled++
  }
  // Any boundary edge never reached by a walk (pinched rims) is still open.
  for (let e = 0; e < holeFrom.length; e++) if (!used[e]) report.openEdgesLeft++

  // ── 5. Inside out? ─────────────────────────────────────────────────────
  const kept: number[] = []
  for (let f = 0; f < triCount; f++) if (keep[f]) kept.push(tv[f * 3], tv[f * 3 + 1], tv[f * 3 + 2])
  for (const v of fills) kept.push(v)
  let volume6 = 0
  for (let i = 0; i < kept.length; i += 3) {
    const a = kept[i]
    const b = kept[i + 1]
    const c = kept[i + 2]
    volume6 +=
      repX[a] * (repY[b] * repZ[c] - repZ[b] * repY[c]) -
      repY[a] * (repX[b] * repZ[c] - repZ[b] * repX[c]) +
      repZ[a] * (repX[b] * repY[c] - repY[b] * repX[c])
  }
  // Only trust the sign when the model is (now) closed.
  if (volume6 < 0 && report.openEdgesLeft === 0) {
    for (let i = 0; i < kept.length; i += 3) {
      const t = kept[i + 1]
      kept[i + 1] = kept[i + 2]
      kept[i + 2] = t
    }
    report.turnedOutsideIn = true
    report.flippedTriangles = triCount - report.removedTriangles - report.flippedTriangles
  }

  const changed =
    report.removedTriangles > 0 ||
    report.flippedTriangles > 0 ||
    report.holesFilled > 0 ||
    report.turnedOutsideIn ||
    // Near-touching vertices were snapped together (moves them < tol).
    moved
  if (!changed) return { geometry: null, report }

  const positions = new Float32Array(kept.length * 3)
  for (let i = 0; i < kept.length; i++) {
    const v = kept[i]
    positions[i * 3] = repX[v]
    positions[i * 3 + 1] = repY[v]
    positions[i * 3 + 2] = repZ[v]
  }
  const out = new THREE.BufferGeometry()
  out.setAttribute('position', new THREE.BufferAttribute(positions, 3))
  return { geometry: out, report }
}

/** One-line summary for the status bar, or null when nothing was done or left. */
export function describeMeshRepair(report: MeshRepairReport): string | null {
  const done: string[] = []
  const plural = (n: number, word: string) => `${n} ${word}${n === 1 ? '' : 's'}`
  if (report.holesFilled) done.push(`filled ${plural(report.holesFilled, 'hole')}`)
  if (report.turnedOutsideIn) done.push('turned it right way out')
  else if (report.flippedTriangles) done.push(`flipped ${plural(report.flippedTriangles, 'face')}`)
  if (report.removedTriangles) done.push(`removed ${plural(report.removedTriangles, 'bad triangle')}`)

  const left: string[] = []
  if (report.openEdgesLeft) left.push(plural(report.openEdgesLeft, 'open edge'))
  if (report.nonManifoldEdges) left.push(plural(report.nonManifoldEdges, 'shared edge'))

  if (!done.length && !left.length) return null
  let msg = done.length ? `Model repaired: ${done.join(', ')}` : 'Model checked'
  if (left.length) {
    msg += ` · still not watertight (${left.join(', ')}); 3MF exports it as-is for the slicer to repair, GLB export may fail`
  }
  return msg
}
