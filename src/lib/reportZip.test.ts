import assert from 'node:assert'
import { unzipSync } from 'fflate'
import { buildReportZip } from './reportZip'

const screenshot = new Uint8Array([1, 2, 3])
const project = new Uint8Array([4, 5])

assert.strictEqual(buildReportZip({}), null)
assert.deepStrictEqual(Object.keys(unzipSync(buildReportZip({ screenshot })!)), ['screenshot.png'])
const both = unzipSync(buildReportZip({ screenshot, project })!)
assert.deepStrictEqual(both['screenshot.png'], screenshot)
assert.deepStrictEqual(both['project.spoolmark'], project)

console.log('reportZip: ok')
