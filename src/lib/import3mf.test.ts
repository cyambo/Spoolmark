import assert from 'node:assert/strict'
import * as THREE from 'three'
import { strFromU8, strToU8, unzipSync, zipSync } from 'fflate'
import { package3mf } from './export3mf'
import { packageColor3mf } from './exportColor3mf'
import { parse3mf, parse3mfTransform } from './import3mf'

const RELS = `<?xml version="1.0" encoding="UTF-8"?>
<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">
  <Relationship Target="/3D/3dmodel.model" Id="rel0" Type="http://schemas.microsoft.com/3dmanufacturing/2013/01/3dmodel"/>
</Relationships>`

/** Unit tetrahedron mesh XML (4 vertices, 4 triangles). */
const TET = `<mesh><vertices>
  <vertex x="0" y="0" z="0"/><vertex x="1" y="0" z="0"/><vertex x="0" y="1" z="0"/><vertex x="0" y="0" z="1"/>
</vertices><triangles>
  <triangle v1="0" v2="2" v3="1"/><triangle v1="0" v2="1" v3="3"/><triangle v1="0" v2="3" v3="2"/><triangle v1="1" v2="2" v3="3"/>
</triangles></mesh>`

function zip(files: Record<string, string>): Uint8Array {
  const z: Record<string, Uint8Array> = {}
  for (const [k, v] of Object.entries(files)) z[k] = strToU8(v)
  return zipSync(z)
}

function bounds(g: THREE.BufferGeometry) {
  g.computeBoundingBox()
  return g.boundingBox!
}

function triCount(g: THREE.BufferGeometry) {
  return g.getAttribute('position').count / 3
}

function testTransform() {
  const m = parse3mfTransform('1 0 0 0 1 0 0 0 1 10 20 30')
  const p = new THREE.Vector3(1, 2, 3).applyMatrix4(m)
  assert.deepEqual(p.toArray(), [11, 22, 33])
  // 90° about Z in 3MF row-vector form: x' = -y, y' = x.
  const r = parse3mfTransform('0 1 0 -1 0 0 0 0 1 0 0 0')
  const q = new THREE.Vector3(1, 0, 0).applyMatrix4(r)
  assert.ok(Math.abs(q.x) < 1e-9 && Math.abs(q.y - 1) < 1e-9)
  assert.equal(parse3mfTransform('garbage').equals(new THREE.Matrix4()), true)
}

function testCoreMeshWithUnitsAndBuildTransforms() {
  const bytes = zip({
    '_rels/.rels': RELS,
    '3D/3dmodel.model': `<?xml version="1.0"?>
<model unit="centimeter" xmlns="http://schemas.microsoft.com/3dmanufacturing/core/2015/02">
  <resources>
    <object id="1" type="model">${TET}</object>
    <object id="2" type="support">${TET}</object>
  </resources>
  <build>
    <item objectid="1" transform="1 0 0 0 1 0 0 0 1 5 0 0"/>
    <item objectid="1"/>
    <item objectid="2"/>
  </build>
</model>`,
  })
  const g = parse3mf(bytes)
  // Two printed copies, support object dropped.
  assert.equal(triCount(g), 8)
  const b = bounds(g)
  // cm → mm: tetra is 10 mm, the shifted copy sits 50 mm along X.
  assert.ok(Math.abs(b.max.x - 60) < 1e-4, `max.x ${b.max.x}`)
  assert.ok(Math.abs(b.max.z - 10) < 1e-4)
}

function testComponentsAndProductionPaths() {
  // Bambu / Orca style: root object refers to meshes in a separate part file.
  const bytes = zip({
    '_rels/.rels': RELS,
    '3D/3dmodel.model': `<?xml version="1.0"?>
<model unit="millimeter" xmlns="http://schemas.microsoft.com/3dmanufacturing/core/2015/02"
  xmlns:p="http://schemas.microsoft.com/3dmanufacturing/production/2015/06">
  <resources>
    <object id="9" p:UUID="x" type="model">
      <components>
        <component p:path="/3D/Objects/object_1.model" objectid="1" transform="1 0 0 0 1 0 0 0 1 0 0 0"/>
        <component p:path="/3D/Objects/object_1.model" objectid="2" transform="2 0 0 0 2 0 0 0 2 0 0 3"/>
      </components>
    </object>
  </resources>
  <build><item objectid="9" transform="1 0 0 0 1 0 0 0 1 100 100 0" printable="1"/></build>
</model>`,
    '3D/Objects/object_1.model': `<?xml version="1.0"?>
<model unit="millimeter" xmlns="http://schemas.microsoft.com/3dmanufacturing/core/2015/02">
  <resources>
    <object id="1" type="model">${TET}</object>
    <object id="2" type="model">${TET}</object>
  </resources>
  <build/>
</model>`,
    'Metadata/thumbnail.png': 'not really a png',
  })
  const g = parse3mf(bytes)
  assert.equal(triCount(g), 8)
  const b = bounds(g)
  assert.ok(Math.abs(b.min.x - 100) < 1e-4)
  assert.ok(Math.abs(b.max.z - 5) < 1e-4, `max.z ${b.max.z}`)
}

function testErrors() {
  assert.throws(() => parse3mf(strToU8('not a zip')), /3MF/)
  assert.throws(
    () =>
      parse3mf(
        zip({
          '3D/3dmodel.model': `<model><resources/><build/></model>`,
        }),
      ),
    /no printable mesh/,
  )
  assert.throws(
    () =>
      parse3mf(
        zip({
          '3D/3dmodel.model': `<model><resources><object id="1"><mesh><vertices><vertex x="0" y="0" z="0"/></vertices><triangles><triangle v1="0" v2="1" v3="2"/></triangles></mesh></object></resources><build><item objectid="1"/></build></model>`,
        }),
      ),
    /missing vertex/,
  )
}

function box(size: number, at: [number, number, number] = [0, 0, 0]) {
  const g = new THREE.BoxGeometry(size, size, size)
  g.translate(...at)
  return g
}

function testRoundTripSlicerExports() {
  for (const slicer of ['orca', 'bambu', 'prusa'] as const) {
    const bytes = package3mf({
      objectName: 'Cube',
      slicer,
      parts: [
        { name: 'Base', extruder: 1, geometry: box(10) },
        { name: 'Logo', extruder: 2, geometry: box(2, [0, 0, 6]) },
      ],
    })
    const g = parse3mf(bytes)
    assert.equal(triCount(g), 24, slicer)
    const b = bounds(g)
    // Exports sit on the bed (min Z = 0); base 10 mm + logo top at 7 mm above centre.
    assert.ok(Math.abs(b.min.z) < 1e-4, `${slicer} min.z ${b.min.z}`)
    assert.ok(Math.abs(b.max.z - 12) < 1e-4, `${slicer} max.z ${b.max.z}`)
  }
}

function testColor3mfPackage() {
  const sticker = box(2, [0, 0, 6])
  const png = new Uint8Array([0x89, 0x50, 0x4e, 0x47, 1, 2, 3])
  const bytes = packageColor3mf({
    objectName: 'Cube',
    base: { name: 'Base', geometry: box(10), color: '#ff8800' },
    stickers: [{ name: 'Logo & co', geometry: sticker, texture: { bytes: png, contentType: 'image/png' } }],
  })
  const files = unzipSync(bytes)
  assert.deepEqual(Array.from(files['3D/Textures/sticker_1.png']), Array.from(png))
  const rels = strFromU8(files['3D/_rels/3dmodel.model.rels'])
  assert.match(rels, /Target="\/3D\/Textures\/sticker_1.png"/)
  assert.match(rels, /3dtexture/)
  const model = strFromU8(files['3D/3dmodel.model'])
  assert.match(model, /displaycolor="#FF8800FF"/)
  assert.match(model, /<m:texture2d id="\d+" path="\/3D\/Textures\/sticker_1.png" contenttype="image\/png"/)
  assert.match(model, /name="Logo &amp; co"/)
  // Every textured corner points at an existing tex2coord.
  const coordCount = (model.match(/<m:tex2coord /g) ?? []).length
  assert.ok(coordCount > 0)
  const corners = [...model.matchAll(/ p[123]="(\d+)"/g)].map((m) => Number(m[1]))
  assert.equal(corners.length, 12 * 3)
  assert.ok(corners.every((c) => c >= 0 && c < coordCount))
  const u = [...model.matchAll(/<m:tex2coord u="([^"]+)" v="([^"]+)"/g)].flatMap((m) => [Number(m[1]), Number(m[2])])
  assert.ok(u.every((x) => x >= 0 && x <= 1))

  // Geometry reads back: base + sticker, sat on the bed.
  const g = parse3mf(bytes)
  assert.equal(triCount(g), 24)
  const b = bounds(g)
  assert.ok(Math.abs(b.min.z) < 1e-4)
  assert.ok(Math.abs(b.max.z - 12) < 1e-4)
}

testTransform()
testCoreMeshWithUnitsAndBuildTransforms()
testComponentsAndProductionPaths()
testErrors()
testRoundTripSlicerExports()
testColor3mfPackage()
console.log('import3mf.test.ts: ok')
