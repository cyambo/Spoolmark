import { writeFileSync, mkdirSync } from 'node:fs'
import { dirname, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'

const out = resolve(dirname(fileURLToPath(import.meta.url)), '../public/sample-cube.stl')

function vec(x, y, z) {
  return new Float32Array([x, y, z])
}

function writeTriangle(view, offset, n, a, b, c) {
  const floats = [...n, ...a, ...b, ...c]
  for (let i = 0; i < floats.length; i++) view.setFloat32(offset + i * 4, floats[i], true)
  view.setUint16(offset + 48, 0, true)
}

const s = 20
const faces = [
  { n: [0, 0, 1], quads: [[-s, -s, s], [s, -s, s], [s, s, s], [-s, s, s]] },
  { n: [0, 0, -1], quads: [[-s, -s, -s], [-s, s, -s], [s, s, -s], [s, -s, -s]] },
  { n: [0, 1, 0], quads: [[-s, s, -s], [-s, s, s], [s, s, s], [s, s, -s]] },
  { n: [0, -1, 0], quads: [[-s, -s, -s], [s, -s, -s], [s, -s, s], [-s, -s, s]] },
  { n: [1, 0, 0], quads: [[s, -s, -s], [s, s, -s], [s, s, s], [s, -s, s]] },
  { n: [-1, 0, 0], quads: [[-s, -s, -s], [-s, -s, s], [-s, s, s], [-s, s, -s]] },
]

const tris = []
for (const f of faces) {
  const [a, b, c, d] = f.quads
  tris.push([f.n, a, b, c])
  tris.push([f.n, a, c, d])
}

const buf = Buffer.alloc(84 + tris.length * 50)
buf.write('Stick-STL sample cube', 0, 'ascii')
buf.writeUInt32LE(tris.length, 80)
const view = new DataView(buf.buffer, buf.byteOffset, buf.byteLength)
let off = 84
for (const [n, a, b, c] of tris) {
  writeTriangle(view, off, n, a, b, c)
  off += 50
}

mkdirSync(dirname(out), { recursive: true })
writeFileSync(out, buf)
console.log(`wrote ${out} (${buf.length} bytes, ${tris.length} tris)`)
