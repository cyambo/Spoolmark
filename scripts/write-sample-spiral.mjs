import { writeFileSync, mkdirSync } from 'node:fs'
import { dirname, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import * as THREE from 'three'

const RADIUS = 8
const HEIGHT = 34
const AMP = 2.2
const LOBES = 3
const TURNS = 1.5
const RADIAL = 64
const HEIGHT_SEGS = 48

function spiralRadius(theta, v) {
  return RADIUS + AMP * Math.cos(LOBES * theta - 2 * Math.PI * TURNS * v)
}

const positions = []
const indices = []
const cols = RADIAL + 1

for (let j = 0; j <= HEIGHT_SEGS; j++) {
  const v = j / HEIGHT_SEGS
  const y = (v - 0.5) * HEIGHT
  for (let i = 0; i <= RADIAL; i++) {
    const theta = (i / RADIAL) * Math.PI * 2
    const r = spiralRadius(theta, v)
    positions.push(r * Math.cos(theta), y, r * Math.sin(theta))
  }
}

for (let j = 0; j < HEIGHT_SEGS; j++) {
  for (let i = 0; i < RADIAL; i++) {
    const a = j * cols + i
    const b = a + 1
    const c = a + cols + 1
    const d = a + cols
    indices.push(a, d, c, a, c, b)
  }
}

const bottomCenter = positions.length / 3
positions.push(0, -HEIGHT / 2, 0)
for (let i = 0; i < RADIAL; i++) indices.push(bottomCenter, i + 1, i)

const topCenter = positions.length / 3
positions.push(0, HEIGHT / 2, 0)
const topRow = HEIGHT_SEGS * cols
for (let i = 0; i < RADIAL; i++) indices.push(topCenter, topRow + i, topRow + i + 1)

const geometry = new THREE.BufferGeometry()
geometry.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3))
geometry.setIndex(indices)
geometry.computeVertexNormals()

const out = resolve(dirname(fileURLToPath(import.meta.url)), '../public/sample-spiral.stl')
const mesh = geometry.index ? geometry.toNonIndexed() : geometry
const pos = mesh.getAttribute('position')
const nrm = mesh.getAttribute('normal')
const tris = pos.count / 3

const buf = Buffer.alloc(84 + tris * 50)
buf.write('Stick-STL sample spiral', 0, 'ascii')
buf.writeUInt32LE(tris, 80)
const view = new DataView(buf.buffer, buf.byteOffset, buf.byteLength)

let off = 84
for (let t = 0; t < tris; t++) {
  const i = t * 3
  const nx = (nrm.getX(i) + nrm.getX(i + 1) + nrm.getX(i + 2)) / 3
  const ny = (nrm.getY(i) + nrm.getY(i + 1) + nrm.getY(i + 2)) / 3
  const nz = (nrm.getZ(i) + nrm.getZ(i + 1) + nrm.getZ(i + 2)) / 3
  const floats = [
    nx,
    ny,
    nz,
    pos.getX(i),
    pos.getY(i),
    pos.getZ(i),
    pos.getX(i + 1),
    pos.getY(i + 1),
    pos.getZ(i + 1),
    pos.getX(i + 2),
    pos.getY(i + 2),
    pos.getZ(i + 2),
  ]
  for (let f = 0; f < floats.length; f++) view.setFloat32(off + f * 4, floats[f], true)
  view.setUint16(off + 48, 0, true)
  off += 50
}

mkdirSync(dirname(out), { recursive: true })
writeFileSync(out, buf)
geometry.dispose()
mesh.dispose()
console.log(`wrote ${out} (${buf.length} bytes, ${tris} tris)`)
