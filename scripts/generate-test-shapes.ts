/**
 * Write the generated test models (src/lib/testShapes.ts) to
 * testdata/fixtures/shapes/<name>.stl as binary STLs.
 *
 *   npm run fixtures:shapes
 */
import { mkdirSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import * as THREE from 'three'
import { STLExporter } from 'three/examples/jsm/exporters/STLExporter.js'
import { TEST_SHAPES, buildTestShape } from '../src/lib/testShapes'

const outDir = join(import.meta.dirname, '..', 'testdata', 'fixtures', 'shapes')
mkdirSync(outDir, { recursive: true })
const exporter = new STLExporter()
for (const shape of TEST_SHAPES) {
  const geometry = await buildTestShape(shape.name)
  const mesh = new THREE.Mesh(geometry)
  const data = exporter.parse(mesh, { binary: true }) as DataView
  writeFileSync(join(outDir, `${shape.name}.stl`), new Uint8Array(data.buffer, data.byteOffset, data.byteLength))
  console.log(`${shape.name}.stl  ${geometry.index!.count / 3} triangles`)
  geometry.dispose()
}
