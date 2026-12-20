#!/usr/bin/env -S npx tsx
/**
 * Refresh public/data/tigertag-ids.json, the names Spoolmark gives the
 * material, brand and aspect ids on a TigerTag spool tag, from the TigerTag
 * reference registry (database/*.json in TigerTag-Project/TigerTag-RFID-Guide,
 * CC0 1.0).
 *
 *   npm run data:tigertag
 *   npm run data:tigertag -- --dry-run
 *   npm run data:tigertag -- --from ../TigerTag-RFID-Guide/database
 *
 * Only id → name pairs are kept (no logos, no catalogue), so the file stays
 * a few kilobytes. It refuses to write a result with far fewer entries than
 * the current file unless --force is given.
 */
import { existsSync, readFileSync, writeFileSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'

const root = join(dirname(fileURLToPath(import.meta.url)), '..')
const OUT = join(root, 'public/data/tigertag-ids.json')
const RAW = 'https://raw.githubusercontent.com/TigerTag-Project/TigerTag-RFID-Guide/main/database'

const argv = process.argv.slice(2)
const dryRun = argv.includes('--dry-run')
const force = argv.includes('--force')
const fromIndex = argv.indexOf('--from')
const from = fromIndex >= 0 ? argv[fromIndex + 1] : undefined

async function load(name: string): Promise<unknown> {
  if (from) return JSON.parse(readFileSync(join(from, name), 'utf8'))
  const res = await fetch(`${RAW}/${name}`)
  if (!res.ok) throw new Error(`${name}: HTTP ${res.status}`)
  return res.json()
}

type Row = Record<string, unknown>

function table(rows: unknown, nameKey: string): Record<string, string> {
  if (!Array.isArray(rows)) throw new Error('Expected a list')
  const out: Record<string, string> = {}
  for (const row of rows as Row[]) {
    const id = row?.id
    const name = row?.[nameKey]
    if (typeof id === 'number' && Number.isInteger(id) && typeof name === 'string' && name.trim()) {
      out[String(id)] = name.trim()
    }
  }
  return out
}

const materials = table(await load('id_material.json'), 'label')
const brands = table(await load('id_brand.json'), 'name')
const aspects = table(await load('id_aspect.json'), 'label')

const snapshot = {
  source: 'TigerTag reference registry, https://github.com/TigerTag-Project/TigerTag-RFID-Guide (database/)',
  license: 'CC0-1.0',
  updated: new Date().toISOString().slice(0, 10),
  materials,
  brands,
  aspects,
}

const count = (s: { materials: object; brands: object }) => Object.keys(s.materials).length + Object.keys(s.brands).length
if (existsSync(OUT) && !force) {
  const current = JSON.parse(readFileSync(OUT, 'utf8'))
  if (count(snapshot) < 0.8 * count(current)) {
    console.error(`Refusing to write: ${count(snapshot)} entries, the current file has ${count(current)} (--force overrides)`)
    process.exit(1)
  }
}
console.log(
  `${Object.keys(materials).length} materials, ${Object.keys(brands).length} brands, ${Object.keys(aspects).length} aspects`,
)
if (!dryRun) {
  writeFileSync(OUT, `${JSON.stringify(snapshot, null, 1)}\n`)
  console.log(`Wrote ${OUT}`)
}
