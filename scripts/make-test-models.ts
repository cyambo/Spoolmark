/**
 * Write the procedural test models (src/lib/testModels.ts) to
 * testdata/fixtures/models as binary STL: npm run fixtures:models
 */
import fs from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { TEST_MODELS, toBinaryStl } from '../src/lib/testModels'

const dir = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../testdata/fixtures/models')
fs.mkdirSync(dir, { recursive: true })
for (const model of TEST_MODELS) {
  const file = path.join(dir, `${model.name}.stl`)
  const bytes = toBinaryStl(model.build())
  fs.writeFileSync(file, bytes)
  console.log(`${path.relative(process.cwd(), file)}  ${(bytes.length / 1024).toFixed(0)} KB  ${model.note}`)
}
