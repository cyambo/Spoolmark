import assert from 'node:assert/strict'
import fs from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { STLLoader } from 'three/examples/jsm/loaders/STLLoader.js'
import { TEST_SHAPES, buildTestShapeSolid } from './testShapes'

const dir = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../../testdata/fixtures/shapes')

async function main() {
  let failed = 0
  for (const shape of TEST_SHAPES) {
    try {
      const solid = await buildTestShapeSolid(shape.name)
      assert.equal(solid.status(), 'NoError', `${shape.name} status`)
      assert.equal(solid.genus(), shape.genus, `${shape.name} genus`)
      const { min, max } = solid.boundingBox()
      assert.ok(Math.abs(min[2]) < 1e-4, `${shape.name} should rest on Z=0, min z ${min[2]}`)
      const tris = solid.numTri()
      solid.delete()

      // The committed STL must match the code; rerun `npm run fixtures:shapes` if not.
      const file = path.join(dir, `${shape.name}.stl`)
      assert.ok(fs.existsSync(file), `missing ${file}; run npm run fixtures:shapes`)
      const buf = fs.readFileSync(file)
      const g = new STLLoader().parse(buf.buffer.slice(buf.byteOffset, buf.byteOffset + buf.byteLength))
      assert.equal(g.getAttribute('position').count / 3, tris, `${shape.name}.stl is stale; run npm run fixtures:shapes`)
      g.computeBoundingBox()
      for (let k = 0; k < 3; k++) {
        assert.ok(Math.abs(g.boundingBox!.min.getComponent(k) - min[k]) < 1e-3, `${shape.name}.stl bbox`)
        assert.ok(Math.abs(g.boundingBox!.max.getComponent(k) - max[k]) < 1e-3, `${shape.name}.stl bbox`)
      }
      console.log(`ok - ${shape.name}`)
    } catch (e) {
      failed++
      console.log(`fail - ${shape.name}`)
      console.error(e)
    }
  }
  const extra = fs.readdirSync(dir).filter((f) => !TEST_SHAPES.some((s) => `${s.name}.stl` === f))
  if (extra.length) {
    failed++
    console.log(`fail - stray files in testdata/fixtures/shapes: ${extra.join(', ')}`)
  }
  if (failed) {
    console.log(`${failed} failed`)
    process.exit(1)
  }
  console.log(`testShapes: all ${TEST_SHAPES.length} passed`)
}

void main()
