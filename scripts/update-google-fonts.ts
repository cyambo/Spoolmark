/**
 * Rewrite src/lib/googleFontFamilies.json, the family names the Google Fonts
 * box suggests. The list is bundled so searching it sends nothing to Google.
 *
 *   npx tsx scripts/update-google-fonts.ts
 *
 * Names come from two npm packages, since neither has them all, and each one is
 * kept only if the Google Fonts CSS API serves it.
 */

import { execFileSync } from 'node:child_process'
import { mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { createRequire } from 'node:module'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { GOOGLE_FONT_STYLES } from '../src/lib/textFonts'

const require = createRequire(import.meta.url)
const work = mkdtempSync(join(tmpdir(), 'google-fonts-'))

function unpack(name: string): string {
  const dir = mkdtempSync(join(work, 'pkg-'))
  execFileSync('npm', ['pack', name, '--pack-destination', dir], { stdio: 'ignore' })
  execFileSync('tar', ['xzf', join(dir, readdirSync(dir)[0]!), '-C', dir])
  return join(dir, 'package')
}

const metadata: { family: string }[] = JSON.parse(
  readFileSync(join(unpack('google-font-metadata'), 'data/api-response.json'), 'utf8'),
)
const remotion: { getAvailableFonts: () => { fontFamily: string }[] } = require(
  join(unpack('@remotion/google-fonts'), 'dist/cjs/index.js'),
)
const candidates = [
  ...new Set([
    ...metadata.map((f) => f.family),
    ...remotion.getAvailableFonts().map((f) => f.fontFamily),
  ]),
]
rmSync(work, { recursive: true, force: true })

async function served(family: string): Promise<boolean> {
  const style = GOOGLE_FONT_STYLES[family]
  const param = encodeURIComponent(family).replace(/%20/g, '+') + (style ? `:${style}` : '')
  const url = `https://fonts.googleapis.com/css2?family=${param}`
  for (let attempt = 0; attempt < 4; attempt++) {
    const res = await fetch(url).catch(() => null)
    if (res?.ok) return true
    if (res?.status === 400) return false
    await new Promise((r) => setTimeout(r, 1000 * 2 ** attempt))
  }
  // Stop rather than drop a family because the network failed.
  throw new Error(`Couldn't check “${family}”`)
}

const families: string[] = []
const refused: string[] = []
let next = 0
await Promise.all(
  Array.from({ length: 8 }, async () => {
    while (next < candidates.length) {
      const family = candidates[next++]!
      ;(await served(family) ? families : refused).push(family)
    }
  }),
)
families.sort((a, b) => a.localeCompare(b, 'en'))

writeFileSync(
  new URL('../src/lib/googleFontFamilies.json', import.meta.url),
  `${JSON.stringify(families, null, 1)}\n`,
)
console.log(`${families.length} families; ${refused.length} refused: ${refused.sort().join(', ')}`)
