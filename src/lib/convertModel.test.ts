import assert from 'node:assert/strict'
import { STLLoader } from 'three/examples/jsm/loaders/STLLoader.js'
import { convertToStl, isConvertibleModel } from './convertModel'
import { objFiles, stlBytes } from './meshFiles'

const parseStl = async (file: File) => {
  const g = new STLLoader().parse(await file.arrayBuffer())
  g.computeBoundingBox()
  return g
}

assert.ok(isConvertibleModel('Part.GLB') && isConvertibleModel('scan.ply'))
assert.ok(!isConvertibleModel('part.stl'))

// A PLY keeps its size and its faces.
{
  const ply = `ply
format ascii 1.0
element vertex 3
property float x
property float y
property float z
element face 1
property list uchar int vertex_indices
end_header
0 0 0
10 0 0
0 20 0
3 0 1 2
`
  const out = await convertToStl(new File([ply], 'scan.ply'))
  assert.equal(out.name, 'scan.stl')
  const g = await parseStl(out)
  assert.equal(g.getAttribute('position').count, 3)
  assert.deepEqual(g.boundingBox!.max.toArray(), [10, 20, 0])
}

// A PLY of points alone is refused.
{
  const points = 'ply\nformat ascii 1.0\nelement vertex 1\nproperty float x\nproperty float y\nproperty float z\nend_header\n0 0 0\n'
  await assert.rejects(convertToStl(new File([points], 'cloud.ply')), /No faces/)
}

// A GLB in meters, Y up, opens in millimeters, Z up.
{
  const positions = new Float32Array([0, 0, 0, 0.01, 0, 0, 0, 0.02, 0])
  const json = JSON.stringify({
    asset: { version: '2.0' },
    scene: 0,
    scenes: [{ nodes: [0] }],
    nodes: [{ mesh: 0 }],
    meshes: [{ primitives: [{ attributes: { POSITION: 0 } }] }],
    accessors: [{ bufferView: 0, componentType: 5126, count: 3, type: 'VEC3', min: [0, 0, 0], max: [0.01, 0.02, 0] }],
    bufferViews: [{ buffer: 0, byteLength: 36 }],
    buffers: [{ byteLength: 36 }],
  })
  const text = new TextEncoder().encode(json.padEnd(Math.ceil(json.length / 4) * 4))
  const glb = new Uint8Array(12 + 8 + text.length + 8 + 36)
  const view = new DataView(glb.buffer)
  ;[0x46546c67, 2, glb.length, text.length, 0x4e4f534a].forEach((v, i) => view.setUint32(i * 4, v, true))
  glb.set(text, 20)
  view.setUint32(20 + text.length, 36, true)
  view.setUint32(24 + text.length, 0x004e4942, true)
  glb.set(new Uint8Array(positions.buffer), 28 + text.length)
  const g = await parseStl(await convertToStl(new File([glb], 'cup.glb')))
  const max = g.boundingBox!.max
  assert.ok(Math.abs(max.x - 10) < 1e-3 && Math.abs(max.z - 20) < 1e-3, `${max.toArray()}`)
}

// The writers.
{
  const tri = new Float32Array([0, 0, 0, 1, 0, 0, 0, 1, 0, 1, 0, 0, 1, 1, 0, 0, 1, 0])
  assert.equal(stlBytes(tri).length, 84 + 2 * 50)
  const { obj, mtl } = objFiles([{ name: 'Red part', color: '#ff0000', triangles: tri }], 'a.mtl')
  assert.equal(obj.match(/^v /gm)!.length, 4, 'corners are shared')
  assert.match(obj, /^mtllib a\.mtl\no 1_Red_part\nusemtl 1_Red_part\n/)
  assert.match(obj, /f 2 4 3/)
  assert.match(mtl, /Kd 1\.0000 0\.0000 0\.0000/)
}

console.log('convertModel: ok')

// STL and OBJ export: one solid per color, none overlapping.
{
  const THREE = await import('three')
  const { packageMeshes } = await import('./export3mf')
  const { unzipSync, strFromU8 } = await import('fflate')
  const box = (x: number, width: number) => new THREE.BoxGeometry(width, 10, 10).translate(x, 0, 0)
  const parts = [
    { name: 'base', extruder: 1, geometry: box(0, 10) },
    { name: 'art', extruder: 2, geometry: box(5, 4) },
  ]
  const colors = [{ name: 'White', color: '#FFFFFF' }, { name: 'Red', color: '#FF0000' }]
  const stl = unzipSync(await packageMeshes({ parts, colors, format: 'stl', stem: 'a' }))
  assert.deepEqual(Object.keys(stl), ['1_White.stl', '2_Red.stl'])
  const base = await parseStl(new File([stl['1_White.stl'] as Uint8Array<ArrayBuffer>], 'b.stl'))
  assert.ok(Math.abs(base.boundingBox!.max.x - 3) < 1e-4, 'the base gives way to the later part')
  const obj = unzipSync(await packageMeshes({ parts, colors, format: 'obj', stem: 'a' }))
  assert.match(strFromU8(obj['a.obj']!), /o 2_Red/)
  assert.match(strFromU8(obj['a.mtl']!), /newmtl 1_White/)
}
console.log('packageMeshes: ok')
