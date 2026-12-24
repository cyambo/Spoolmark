import assert from 'node:assert'
import { readFileSync } from 'node:fs'
import path from 'node:path'
import { pathToFileURL } from 'node:url'
import { fileFromArgs, MODEL_EXTENSIONS, OPEN_EXTENSIONS } from '../../desktop/openFiles.js'

const cwd = path.resolve('/work')
assert.equal(fileFromArgs(['spoolmark.exe'], cwd), null)
assert.equal(fileFromArgs(['electron', '.'], cwd), null)
assert.equal(fileFromArgs(['spoolmark.exe', '--flag=a.stl', 'notes.txt'], cwd), null)
assert.equal(fileFromArgs(['spoolmark.exe', '--x', 'Box.STL'], cwd), path.join(cwd, 'Box.STL'))
assert.equal(fileFromArgs(['electron', '.', 'a.spoolmark'], cwd), path.join(cwd, 'a.spoolmark'))
const url = pathToFileURL(path.join(cwd, 'my box.3mf')).href
assert.equal(fileFromArgs(['spoolmark', url], cwd), path.join(cwd, 'my box.3mf'))

// The installers register exactly what the app opens: projects as its own type,
// models only as an "Open with" choice.
const { build } = JSON.parse(readFileSync('desktop/package.json', 'utf8'))
type Association = { ext: string | string[]; rank: string }
const mac: Association[] = build.mac.fileAssociations
assert.deepEqual(mac.flatMap((a) => a.ext), OPEN_EXTENSIONS)
assert.deepEqual(mac.map((a) => a.rank), ['Owner', 'Alternate'])
assert.deepEqual(build.win.fileAssociations.map((a: Association) => a.ext), ['spoolmark'])
const nsis = readFileSync('desktop/build/installer.nsh', 'utf8')
for (const ext of MODEL_EXTENSIONS) {
  assert.ok(nsis.includes(`WriteRegStr SHELL_CONTEXT "Software\\Classes\\.${ext}\\OpenWithProgids"`), ext)
  assert.ok(nsis.includes(`DeleteRegValue SHELL_CONTEXT "Software\\Classes\\.${ext}\\OpenWithProgids"`), ext)
}
assert.deepEqual(build.linux.fileAssociations.map((a: Association) => a.ext), ['spoolmark'])
for (const ext of MODEL_EXTENSIONS) assert.ok(build.linux.mimeTypes.includes(`model/${ext}`), ext)
assert.ok(build.files.includes('openFiles.js'))

console.log('desktop open files tests passed')
