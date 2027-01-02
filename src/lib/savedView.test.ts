import assert from 'node:assert/strict'
import { parseProjectValue, projectToJson } from './projectFile'
import { parseSavedView, sameView } from './savedView'

const turned = { rotation: [0, 0.70711, 0, 0.70711], pan: [1, -2, 0], zoom: 1.5 }
assert.deepEqual(parseSavedView(turned), turned)
assert.deepEqual(parseSavedView({ rotation: [0, 0, 0, 1], pan: [0, 0, 0], zoom: 1 }), { rotation: [0, 0, 0, 1] })
for (const bad of [null, {}, { rotation: [0, 0, 0] }, { rotation: [0, 0, 0, 0] }, { rotation: [0, NaN, 0, 1] }]) {
  assert.equal(parseSavedView(bad), undefined)
}
assert.ok(sameView(parseSavedView(turned), parseSavedView({ ...turned, rotation: turned.rotation.map((v) => -v) })))
assert.ok(!sameView(parseSavedView(turned), undefined))
assert.ok(!sameView(parseSavedView(turned), parseSavedView({ ...turned, zoom: 2 })))

// Saved in the project and read back; a project without one has none.
const project = parseProjectValue({ format: 'spoolmark', version: '1.6', filaments: [], stickers: [], view: turned })
assert.deepEqual(project.view, turned)
assert.deepEqual(parseProjectValue(JSON.parse(JSON.stringify(projectToJson(project)))).view, turned)
assert.equal('view' in parseProjectValue({ format: 'spoolmark', version: '1.6', filaments: [], stickers: [] }), false)
console.log('savedView tests passed')

// An angled view, rounded as it is saved, still matches itself.
{
  const angled = parseSavedView({ rotation: [0.203441, -0.211694, -0.045101, 0.954862] })!
  assert.ok(sameView(angled, angled))
}
console.log('savedView angled: ok')
