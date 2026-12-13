import assert from 'node:assert/strict'
import { strToU8, zipSync } from 'fflate'
import { describe3mfImport, parse3mf } from './load3mf.js'

const RELS = `<?xml version="1.0" encoding="UTF-8"?>
<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">
  <Relationship Target="/3D/3dmodel.model" Id="rel0" Type="http://schemas.microsoft.com/3dmanufacturing/2013/01/3dmodel"/>
</Relationships>`

/** A unit tetrahedron as an <object>. */
function tetra(id: number, type = 'model'): string {
  return `<object id="${id}" type="${type}"><mesh>
    <vertices>
      <vertex x="0" y="0" z="0"/><vertex x="1" y="0" z="0"/>
      <vertex x="0" y="1" z="0"/><vertex x="0" y="0" z="1"/>
    </vertices>
    <triangles>
      <triangle v1="0" v2="2" v3="1"/><triangle v1="0" v2="1" v3="3"/>
      <triangle v1="0" v2="3" v3="2"/><triangle v1="1" v2="2" v3="3"/>
    </triangles>
  </mesh></object>`
}

function model(body: string, unit = 'millimeter'): string {
  return `<?xml version="1.0" encoding="UTF-8"?>
<model unit="${unit}" xml:lang="en-US" xmlns="http://schemas.microsoft.com/3dmanufacturing/core/2015/02"
  xmlns:p="http://schemas.microsoft.com/3dmanufacturing/production/2015/06">
  <!-- <object id="99"><mesh/></object> -->
  ${body}
</model>`
}

function zip(files: Record<string, string>): Uint8Array {
  const entries: Record<string, Uint8Array> = {}
  for (const [k, v] of Object.entries(files)) entries[k] = strToU8(v)
  return zipSync(entries)
}

function bounds(p: Float32Array) {
  const min = [Infinity, Infinity, Infinity]
  const max = [-Infinity, -Infinity, -Infinity]
  for (let i = 0; i < p.length; i += 3) {
    for (let k = 0; k < 3; k++) {
      min[k] = Math.min(min[k]!, p[i + k]!)
      max[k] = Math.max(max[k]!, p[i + k]!)
    }
  }
  return { min, max }
}

// Plain mesh object with a build transform (translate 10, 20, 30).
{
  const bytes = zip({
    '_rels/.rels': RELS,
    '3D/3dmodel.model': model(
      `<resources>${tetra(1)}</resources>
       <build><item objectid="1" transform="1 0 0 0 1 0 0 0 1 10 20 30"/></build>`,
    ),
  })
  const mesh = parse3mf(bytes)
  assert.equal(mesh.positions.length, 4 * 9)
  assert.equal(mesh.itemCount, 1)
  const b = bounds(mesh.positions)
  assert.deepEqual(b.min, [10, 20, 30])
  assert.deepEqual(b.max, [11, 21, 31])
}

// Units: an inch model comes out in millimetres; scaled transform composes.
{
  const bytes = zip({
    '3D/3dmodel.model': model(
      `<resources>${tetra(1)}</resources>
       <build><item objectid="1" transform="2 0 0 0 2 0 0 0 2 0 0 0"/></build>`,
      'inch',
    ),
  })
  const b = bounds(parse3mf(bytes).positions)
  assert.ok(Math.abs(b.max[0]! - 50.8) < 1e-4)
}

// Bambu / Orca layout: root object made of components in another model file;
// one component is a modifier (model_settings.config) and is left out. A
// second, non-printable build item is skipped.
{
  const bytes = zip({
    '_rels/.rels': RELS,
    '3D/3dmodel.model': model(
      `<resources>
        <object id="5" type="model"><components>
          <component p:path="/3D/Objects/object_1.model" objectid="1" transform="1 0 0 0 1 0 0 0 1 0 0 0"/>
          <component p:path="/3D/Objects/object_1.model" objectid="2" transform="1 0 0 0 1 0 0 0 1 5 0 0"/>
        </components></object>
        <object id="6" type="model"><components>
          <component p:path="/3D/Objects/object_1.model" objectid="1"/>
        </components></object>
      </resources>
      <build>
        <item objectid="5" transform="1 0 0 0 1 0 0 0 1 128 128 0" printable="1"/>
        <item objectid="6" printable="0"/>
      </build>`,
    ),
    '3D/Objects/object_1.model': model(`<resources>${tetra(1)}${tetra(2)}</resources><build/>`),
    'Metadata/model_settings.config': `<?xml version="1.0" encoding="UTF-8"?>
<config>
  <object id="5">
    <metadata key="name" value="Box"/>
    <part id="1" subtype="normal_part"><metadata key="name" value="Box"/></part>
    <part id="2" subtype="modifier_part"><metadata key="name" value="Mod"/></part>
  </object>
</config>`,
    'Metadata/plate_1.png': 'not an image',
  })
  const mesh = parse3mf(bytes)
  assert.equal(mesh.positions.length, 4 * 9, 'only the normal part is kept')
  assert.equal(mesh.skippedVolumes, 1)
  assert.equal(mesh.itemCount, 1)
  const b = bounds(mesh.positions)
  assert.deepEqual(b.min, [128, 128, 0])
}

// PrusaSlicer layout: one mesh, volumes as triangle ranges; the modifier
// volume (triangles 4–7) is dropped. Support objects are ignored.
{
  const two = `<object id="1" type="model"><mesh>
    <vertices>
      <vertex x="0" y="0" z="0"/><vertex x="1" y="0" z="0"/><vertex x="0" y="1" z="0"/><vertex x="0" y="0" z="1"/>
      <vertex x="5" y="0" z="0"/><vertex x="6" y="0" z="0"/><vertex x="5" y="1" z="0"/><vertex x="5" y="0" z="1"/>
    </vertices>
    <triangles>
      <triangle v1="0" v2="2" v3="1"/><triangle v1="0" v2="1" v3="3"/><triangle v1="0" v2="3" v3="2"/><triangle v1="1" v2="2" v3="3"/>
      <triangle v1="4" v2="6" v3="5"/><triangle v1="4" v2="5" v3="7"/><triangle v1="4" v2="7" v3="6"/><triangle v1="5" v2="6" v3="7"/>
      <triangle v1="0" v2="1" v3="99"/>
    </triangles>
  </mesh></object>`
  const bytes = zip({
    '3D/3dmodel.model': model(
      `<resources>${two}${tetra(2, 'support')}</resources>
       <build><item objectid="1"/><item objectid="2"/></build>`,
    ),
    'Metadata/Slic3r_PE_model.config': `<?xml version="1.0" encoding="utf-8"?>
<config>
 <object id="1" instances_count="1">
  <volume firstid="0" lastid="3"><metadata type="volume" key="name" value="Part"/></volume>
  <volume firstid="4" lastid="8">
   <metadata type="volume" key="name" value="Modifier"/>
   <metadata type="volume" key="modifier" value="1"/>
  </volume>
 </object>
</config>`,
  })
  const mesh = parse3mf(bytes)
  assert.equal(mesh.positions.length, 4 * 9)
  assert.equal(mesh.skippedVolumes, 1)
  assert.equal(bounds(mesh.positions).max[0], 1)
}

/** A unit tetrahedron whose four triangles carry `extra[i]` as attributes. */
function tetraWith(id: number, extra: string[], objectAttrs = ''): string {
  const tris = [
    [0, 2, 1],
    [0, 1, 3],
    [0, 3, 2],
    [1, 2, 3],
  ]
  return `<object id="${id}" type="model" ${objectAttrs}><mesh>
    <vertices>
      <vertex x="0" y="0" z="0"/><vertex x="1" y="0" z="0"/>
      <vertex x="0" y="1" z="0"/><vertex x="0" y="0" z="1"/>
    </vertices>
    <triangles>${tris.map(([a, b, c], i) => `<triangle v1="${a}" v2="${b}" v3="${c}" ${extra[i] ?? ''}/>`).join('')}</triangles>
  </mesh></object>`
}

// A plain model reports nothing lost.
{
  const mesh = parse3mf(
    zip({
      '3D/3dmodel.model': model(
        `<resources>${tetra(1)}</resources><build><item objectid="1"/></build>`,
      ),
    }),
  )
  assert.equal(mesh.paintedTriangles, 0)
  assert.equal(mesh.colourCount, 0)
  assert.equal(mesh.textured, false)
  assert.equal(mesh.filamentCount, 1)
  assert.equal(describe3mfImport(mesh), null)
}

// Bambu Studio / OrcaSlicer paint: paint_color on triangles.
{
  const mesh = parse3mf(
    zip({
      '3D/3dmodel.model': model(
        `<resources>${tetraWith(1, ['paint_color="4"', 'paint_color="8"', '', 'paint_color=""'])}</resources>
         <build><item objectid="1"/></build>`,
      ),
    }),
  )
  assert.equal(mesh.positions.length, 4 * 9, 'painted model still loads every triangle')
  assert.equal(mesh.paintedTriangles, 2)
  assert.match(describe3mfImport(mesh)!, /painting not imported/)
}

// PrusaSlicer paint: slic3rpe:mmu_segmentation; seam / support painting is not colour.
{
  const mesh = parse3mf(
    zip({
      '3D/3dmodel.model': model(
        `<resources>${tetraWith(1, [
          'slic3rpe:mmu_segmentation="8"',
          'slic3rpe:custom_seam="4"',
          'slic3rpe:custom_supports="8"',
          'slic3rpe:mmu_segmentation="1C2A3"',
        ])}</resources>
         <build><item objectid="1"/></build>`,
      ),
    }),
  )
  assert.equal(mesh.paintedTriangles, 2)
}

// Core-spec colours: a colour group on the object, overridden per triangle.
{
  const mesh = parse3mf(
    zip({
      '3D/3dmodel.model': model(
        `<resources>
          <m:colorgroup id="5" xmlns:m="http://schemas.microsoft.com/3dmanufacturing/material/2015/02">
            <m:color color="#FF0000"/><m:color color="#00FF00"/><m:color color="#0000FF"/>
          </m:colorgroup>
          ${tetraWith(1, ['', 'p1="1"', 'p1="2"', 'pid="5" p1="1"'], 'pid="5" pindex="0"')}
        </resources>
        <build><item objectid="1"/></build>`,
      ),
    }),
  )
  assert.equal(mesh.colourCount, 3)
  assert.match(describe3mfImport(mesh)!, /3 colours not imported/)
}

// One base material on everything is just the default: no warning.
{
  const mesh = parse3mf(
    zip({
      '3D/3dmodel.model': model(
        `<resources>
          <basematerials id="2"><base name="PLA" displaycolor="#FFFFFF"/></basematerials>
          ${tetraWith(1, [], 'pid="2" pindex="0"')}
        </resources>
        <build><item objectid="1"/></build>`,
      ),
    }),
  )
  assert.equal(mesh.colourCount, 1)
  assert.equal(describe3mfImport(mesh), null)
}

// Textured mesh.
{
  const mesh = parse3mf(
    zip({
      '3D/3dmodel.model': model(
        `<resources>
          <m:texture2dgroup id="7" texid="6" xmlns:m="http://schemas.microsoft.com/3dmanufacturing/material/2015/02"/>
          ${tetraWith(1, ['pid="7" p1="0" p2="1" p3="2"'])}
        </resources>
        <build><item objectid="1"/></build>`,
      ),
    }),
  )
  assert.equal(mesh.textured, true)
}

// Bambu / Orca: parts of one object on different filaments; the modifier's doesn't count.
{
  const bytes = zip({
    '3D/3dmodel.model': model(
      `<resources>${tetra(1)}${tetra(2)}${tetra(3)}
        <object id="4" type="model"><components>
          <component objectid="1"/><component objectid="2"/><component objectid="3"/>
        </components></object></resources>
       <build><item objectid="4"/></build>`,
    ),
    'Metadata/model_settings.config': `<?xml version="1.0" encoding="UTF-8"?>
<config>
  <object id="4">
    <metadata key="name" value="Thing"/>
    <metadata key="extruder" value="1"/>
    <part id="1" subtype="normal_part"><metadata key="name" value="Body"/></part>
    <part id="2" subtype="normal_part"><metadata key="extruder" value="3"/></part>
    <part id="3" subtype="modifier_part"><metadata key="extruder" value="5"/></part>
  </object>
</config>`,
  })
  const mesh = parse3mf(bytes)
  assert.equal(mesh.filamentCount, 2)
  assert.equal(
    describe3mfImport(mesh),
    '3MF: parts on 2 filaments not imported, so the model is one colour and exports that way, left out 1 modifier / negative volume',
  )
}

// PrusaSlicer: volumes on different extruders ("0" = the object's).
{
  const bytes = zip({
    '3D/3dmodel.model': model(
      `<resources>${tetraWith(1, ['slic3rpe:mmu_segmentation="4"'])}</resources>
       <build><item objectid="1"/></build>`,
    ),
    'Metadata/Slic3r_PE_model.config': `<?xml version="1.0" encoding="utf-8"?>
<config>
 <object id="1" instances_count="1">
  <metadata type="object" key="extruder" value="2"/>
  <volume firstid="0" lastid="1"><metadata type="volume" key="extruder" value="0"/></volume>
  <volume firstid="2" lastid="3"><metadata type="volume" key="extruder" value="4"/></volume>
 </object>
</config>`,
  })
  const mesh = parse3mf(bytes)
  assert.equal(mesh.filamentCount, 2)
  assert.match(describe3mfImport(mesh)!, /^3MF: painting and parts on 2 filaments not imported/)
}

assert.throws(() => parse3mf(new Uint8Array([1, 2, 3])), /Not a 3MF/)
assert.throws(
  () => parse3mf(zip({ '3D/3dmodel.model': model('<resources/><build/>') })),
  /no printable mesh/,
)

console.log('load3mf.test.ts: ok')
