import { writeFileSync, mkdirSync } from 'node:fs'
import { dirname, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import * as THREE from 'three'

const out = resolve(dirname(fileURLToPath(import.meta.url)), '../public/sample-torus.stl')

const geometry = new THREE.TorusGeometry(12, 3.6, 28, 64)
geometry.computeVertexNormals()
const mesh = geometry.index ? geometry.toNonIndexed() : geometry
const pos = mesh.getAttribute('position')
const nrm = mesh.getAttribute('normal')
const tris = pos.count / 3

const buf = Buffer.alloc(84 + tris * 50)
buf.write('Stick-STL sample torus', 0, 'ascii')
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
console.log(`wrote ${out} (${buf.length} bytes, ${tris} tris)`)
