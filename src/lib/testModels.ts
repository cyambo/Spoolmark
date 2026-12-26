/**
 * Procedural test models: shapes that stress sticker placement and export in
 * ways Benchy and the brain do not (thin parts, holes, tiny and huge scale,
 * low-poly facets, scan-like noise, open meshes, fine detail).
 *
 * Built in code, so there is nothing to license. Each is Z-up in millimeters,
 * like an STL. `npm run fixtures:models` writes them to testdata/fixtures/models
 * for the end-to-end and slicer tests (and for trying them in the app); the
 * unit tests build them in memory.
 */
import * as THREE from 'three'
import { mergeGeometries, mergeVertices } from 'three/examples/jsm/utils/BufferGeometryUtils.js'

export interface TestModel {
  /** File name without extension. */
  name: string
  /** What it tests. */
  note: string
  build(): THREE.BufferGeometry
  /**
   * Whether the mesh is closed (watertight). Open meshes cannot be sliced
   * and only go through the placement tests.
   */
  closed: boolean
}

/** Indexed, welded, with normals: the shape the app works on. */
function finish(g: THREE.BufferGeometry): THREE.BufferGeometry {
  const plain = g.index ? g.toNonIndexed() : g
  plain.deleteAttribute('normal')
  plain.deleteAttribute('uv')
  const welded = mergeVertices(plain, 1e-4)
  // Lathe and sphere poles weld into zero-area triangles: drop them.
  const index = welded.index!
  const kept: number[] = []
  for (let t = 0; t < index.count; t += 3) {
    const a = index.getX(t)
    const b = index.getX(t + 1)
    const c = index.getX(t + 2)
    if (a !== b && b !== c && a !== c) kept.push(a, b, c)
  }
  welded.setIndex(kept)
  welded.computeVertexNormals()
  welded.computeBoundingBox()
  return welded
}

function circlePath(cx: number, cy: number, r: number, clockwise: boolean) {
  const p = new THREE.Path()
  p.absarc(cx, cy, r, 0, Math.PI * 2, clockwise)
  return p
}

/** A 1.2 mm plate with three through-holes. */
function thinPlate() {
  const s = new THREE.Shape()
  s.moveTo(-30, -20)
  s.lineTo(30, -20)
  s.lineTo(30, 20)
  s.lineTo(-30, 20)
  s.closePath()
  s.holes.push(circlePath(-15, 0, 5, true), circlePath(0, 0, 3, true), circlePath(15, 0, 5, true))
  return new THREE.ExtrudeGeometry(s, { depth: 1.2, bevelEnabled: false, curveSegments: 32 })
}

/** A nail: 3 mm shank, pointed tip, flat head. Small and thin. */
function nail() {
  const pts = [
    new THREE.Vector2(0, 0),
    new THREE.Vector2(1.5, 4),
    new THREE.Vector2(1.5, 38),
    new THREE.Vector2(4, 38),
    new THREE.Vector2(4, 39.5),
    new THREE.Vector2(0, 39.5),
  ]
  // Lathe turns around Y; stand it on Z.
  return new THREE.LatheGeometry(pts, 32).rotateX(Math.PI / 2)
}

/** A 12-tooth gear with a bore: low-poly facets and sharp edges. */
function gear() {
  const teeth = 12
  const s = new THREE.Shape()
  for (let i = 0; i < teeth * 4; i++) {
    const a = (i / (teeth * 4)) * Math.PI * 2
    const r = i % 4 < 2 ? 25 : 20
    const x = Math.cos(a) * r
    const y = Math.sin(a) * r
    if (i === 0) s.moveTo(x, y)
    else s.lineTo(x, y)
  }
  s.closePath()
  s.holes.push(circlePath(0, 0, 5, true))
  return new THREE.ExtrudeGeometry(s, { depth: 8, bevelEnabled: false, curveSegments: 12 })
}

/** Deterministic pseudo-random numbers (mulberry32). */
function rng(seed: number) {
  return () => {
    seed |= 0
    seed = (seed + 0x6d2b79f5) | 0
    let t = Math.imul(seed ^ (seed >>> 15), 1 | seed)
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296
  }
}

/** A sphere with bumpy, scan-like noise on every vertex. */
function noisySphere() {
  const g = mergeVertices(new THREE.IcosahedronGeometry(25, 24).deleteAttribute('normal').deleteAttribute('uv'))
  const pos = g.getAttribute('position')
  const rand = rng(7)
  const v = new THREE.Vector3()
  for (let i = 0; i < pos.count; i++) {
    v.fromBufferAttribute(pos, i)
    // Smooth lumps plus fine per-vertex grain.
    const lumps = 0.8 * Math.sin(v.x * 0.35) * Math.sin(v.y * 0.3) * Math.sin(v.z * 0.4)
    const grain = (rand() - 0.5) * 0.3
    v.setLength(25 + lumps + grain)
    pos.setXYZ(i, v.x, v.y, v.z)
  }
  return g
}

/** A bowl: a sphere with its top cut away, zero thickness (open mesh). */
function openBowl() {
  return new THREE.SphereGeometry(25, 48, 24, 0, Math.PI * 2, Math.PI * 0.35, Math.PI * 0.65).rotateX(
    -Math.PI / 2,
  )
}

/** An 8 mm cube: smaller than the default sticker. */
function tinyCube() {
  return new THREE.BoxGeometry(8, 8, 8).translate(0, 0, 4)
}

/** A 300 × 200 × 150 mm block: a sticker is a speck on it. */
function hugeBlock() {
  return new THREE.BoxGeometry(300, 200, 150, 4, 4, 4).translate(0, 0, 75)
}

/** A block with 0.8 mm ribs and 0.8 mm gaps on top: detail near the cell size. */
function ribbedBlock() {
  const s = new THREE.Shape()
  const width = 40
  const base = 6
  const rib = 1.5
  const pitch = 1.6
  s.moveTo(-width / 2, 0)
  s.lineTo(width / 2, 0)
  s.lineTo(width / 2, base)
  let x = width / 2
  while (x - pitch >= -width / 2) {
    s.lineTo(x, base + rib)
    s.lineTo(x - pitch / 2, base + rib)
    s.lineTo(x - pitch / 2, base)
    s.lineTo(x - pitch, base)
    x -= pitch
  }
  s.lineTo(-width / 2, base)
  s.closePath()
  // Profile in XY, extruded 30 mm; turn so the ribs face +Z.
  return new THREE.ExtrudeGeometry(s, { depth: 30, bevelEnabled: false }).rotateX(Math.PI / 2).translate(0, 15, 0)
}

/** A figure built as people model them: a ball, an arm and a foot stuck into a body. */
function overlappingBodies(): THREE.BufferGeometry {
  const parts = [
    new THREE.CylinderGeometry(10, 12, 30, 64).rotateX(Math.PI / 2),
    new THREE.SphereGeometry(11, 48, 32).translate(0, 0, 20),
    new THREE.CapsuleGeometry(3.5, 18, 12, 32).rotateZ(Math.PI / 2.6).translate(13, 0, 6),
    new THREE.BoxGeometry(30, 30, 6).translate(0, 0, -15),
  ].map((g) => (g.index ? g.toNonIndexed() : g))
  return mergeGeometries(parts)!
}

export const TEST_MODELS: TestModel[] = [
  { name: 'thin_plate', note: '1.2 mm plate with through-holes', build: () => finish(thinPlate()), closed: true },
  { name: 'nail', note: 'small, thin, round', build: () => finish(nail()), closed: true },
  { name: 'gear', note: 'low-poly facets and sharp teeth', build: () => finish(gear()), closed: true },
  { name: 'noisy_sphere', note: 'scan-like bumpy surface', build: () => finish(noisySphere()), closed: true },
  { name: 'open_bowl', note: 'open, zero-thickness mesh', build: () => finish(openBowl()), closed: false },
  { name: 'tiny_cube', note: 'smaller than the sticker', build: () => finish(tinyCube()), closed: true },
  { name: 'huge_block', note: '300 mm: the sticker is a speck', build: () => finish(hugeBlock()), closed: true },
  {
    name: 'overlapping_bodies',
    note: 'separate closed bodies pushed into each other, never joined',
    build: () => finish(overlappingBodies()),
    closed: true,
  },
  { name: 'ribbed_block', note: 'ribs near the cell size', build: () => finish(ribbedBlock()), closed: true },
]

/** Binary STL bytes for a geometry (Z-up mm, as built). */
export function toBinaryStl(geometry: THREE.BufferGeometry): Uint8Array {
  const g = geometry.index ? geometry.toNonIndexed() : geometry
  const pos = g.getAttribute('position')
  const tris = pos.count / 3
  const out = new DataView(new ArrayBuffer(84 + tris * 50))
  out.setUint32(80, tris, true)
  const a = new THREE.Vector3()
  const b = new THREE.Vector3()
  const c = new THREE.Vector3()
  const n = new THREE.Vector3()
  let o = 84
  for (let t = 0; t < tris; t++) {
    a.fromBufferAttribute(pos, t * 3)
    b.fromBufferAttribute(pos, t * 3 + 1)
    c.fromBufferAttribute(pos, t * 3 + 2)
    n.subVectors(c, b).cross(new THREE.Vector3().subVectors(a, b)).normalize()
    for (const v of [n, a, b, c]) {
      out.setFloat32(o, v.x, true)
      out.setFloat32(o + 4, v.y, true)
      out.setFloat32(o + 8, v.z, true)
      o += 12
    }
    o += 2
  }
  return new Uint8Array(out.buffer)
}
