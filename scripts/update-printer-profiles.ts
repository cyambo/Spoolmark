#!/usr/bin/env -S npx tsx
/**
 * Regenerate src/lib/printerCatalog.generated.ts from the printer (machine)
 * system presets that ship with Orca Slicer and Bambu Studio.
 *
 *   npm run data:printers
 *   npm run data:printers -- --dry-run
 *   npm run data:printers -- --orca ../OrcaSlicer --bambu ../BambuStudio
 *
 * Without --orca / --bambu it makes a shallow, sparse git clone of each
 * slicer's resources/profiles folder into a temporary directory (needs git
 * and access to github.com). Each printer model gets, per slicer, the exact
 * preset name for each nozzle, the bed outline (`printable_area`) and
 * `printable_height`, with `inherits` chains resolved.
 *
 * Refuses to write if the result looks wrong (far fewer printers than the
 * current file) unless --force is given, and lists printers that would
 * disappear, since saved choices refer to them by id.
 */
import { execFileSync } from 'node:child_process'
import { existsSync, mkdtempSync, readFileSync, readdirSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'
import type { CatalogPrinter, CatalogSlicerPresets } from '../src/lib/printerCatalogTypes'

const root = join(dirname(fileURLToPath(import.meta.url)), '..')
const OUT = join(root, 'src/lib/printerCatalog.generated.ts')

const REPOS = {
  orca: 'https://github.com/SoftFever/OrcaSlicer.git',
  bambu: 'https://github.com/bambulab/BambuStudio.git',
} as const
type Source = keyof typeof REPOS

/** Vendor folders that are not real printers. */
const SKIP_VENDORS = new Set(['blacklist', 'Custom', 'OrcaArena', 'OrcaFilamentLibrary'])
/** Shown brand names where the vendor file's own name reads badly. */
const BRAND_NAMES: Record<string, string> = { BBL: 'Bambu Lab' }
/** Nozzles Spoolmark offers. Others are kept only for printers that have none of these. */
const APP_NOZZLES = ['0.2', '0.4', '0.6', '0.8']

type Args = { orca?: string; bambu?: string; dryRun: boolean; force: boolean }

function parseArgs(argv: string[]): Args {
  const args: Args = { dryRun: false, force: false }
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i]
    const next = () => {
      const v = argv[++i]
      if (v == null) throw new Error(`${a} needs a value`)
      return v
    }
    if (a === '--orca') args.orca = next()
    else if (a === '--bambu') args.bambu = next()
    else if (a === '--dry-run') args.dryRun = true
    else if (a === '--force') args.force = true
    else if (a === '--help' || a === '-h') {
      console.log(readFileSync(fileURLToPath(import.meta.url), 'utf8').split('*/')[0])
      process.exit(0)
    } else throw new Error(`Unknown argument: ${a}`)
  }
  return args
}

function git(cwd: string, ...args: string[]): string {
  return execFileSync('git', args, { cwd, encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] }).trim()
}

/** A checkout holding resources/profiles, and the commit it is at. */
function checkout(source: Source, given: string | undefined, tmp: string): { dir: string; commit: string } {
  if (given) {
    let commit = 'local'
    try {
      commit = git(given, 'rev-parse', '--short=12', 'HEAD')
    } catch {
      // Not a git checkout: fine, just unversioned.
    }
    return { dir: given, commit }
  }
  const dir = join(tmp, source)
  console.log(`cloning ${REPOS[source]} (resources/profiles only)…`)
  execFileSync(
    'git',
    ['clone', '--quiet', '--depth', '1', '--filter=blob:none', '--sparse', REPOS[source], dir],
    { stdio: 'inherit' },
  )
  git(dir, 'sparse-checkout', 'set', 'resources/profiles')
  return { dir, commit: git(dir, 'rev-parse', '--short=12', 'HEAD') }
}

type Json = Record<string, unknown>

type Preset = {
  vendor: string
  name: string
  model: string
  nozzle: string
  area: string[]
  height: number
  /** The process preset the machine preset selects by default, if the vendor ships it. */
  process?: string
}

function readJson(path: string): Json | null {
  try {
    return JSON.parse(readFileSync(path, 'utf8')) as Json
  } catch {
    return null
  }
}

/** Every instantiable machine preset of every vendor, inheritance resolved. */
function machinePresets(profilesDir: string): { presets: Preset[]; brands: Map<string, string> } {
  const presets: Preset[] = []
  const brands = new Map<string, string>()
  for (const file of readdirSync(profilesDir).sort()) {
    if (!file.endsWith('.json')) continue
    const vendor = file.slice(0, -5)
    if (SKIP_VENDORS.has(vendor)) continue
    const index = readJson(join(profilesDir, file))
    if (!index) continue
    brands.set(vendor, BRAND_NAMES[vendor] ?? String(index.name ?? vendor))
    const byName = new Map<string, Json>()
    for (const m of (index.machine_list ?? []) as { name: string; sub_path: string }[]) {
      const j = readJson(join(profilesDir, vendor, m.sub_path))
      if (j) byName.set(m.name, j)
    }
    const resolve = (name: string, depth = 0): Json => {
      const own = byName.get(name)
      if (!own || depth > 30) return {}
      const base = typeof own.inherits === 'string' && own.inherits ? resolve(own.inherits, depth + 1) : {}
      return { ...base, ...own }
    }
    const processes = new Set(((index.process_list ?? []) as { name: string }[]).map((p) => p.name))
    for (const [name, own] of byName) {
      if (String(own.instantiation ?? 'true').toLowerCase() !== 'true') continue
      const r = resolve(name)
      const model = typeof r.printer_model === 'string' ? r.printer_model.trim() : ''
      const variant = String(r.printer_variant ?? '').trim()
      const diameters = ([] as unknown[])
        .concat(r.nozzle_diameter ?? [])
        .flatMap((d) => String(d).split(','))
        .map((d) => d.trim())
        .filter(Boolean)
      // Mixed-nozzle presets ("0.4+0.6") have no single nozzle size to match.
      if (!model || !/^\d+(\.\d+)?$/.test(variant)) continue
      if (diameters.length && diameters.some((d) => Number(d) !== Number(variant))) continue
      // Usually a list of "XxY" corners; a few presets write it as one comma-separated string.
      const area = ([] as unknown[])
        .concat(r.printable_area ?? [])
        .flatMap((c) => String(c).split(','))
        .map((c) => c.trim())
        .filter((c) => /^-?[\d.e+-]+x-?[\d.e+-]+$/i.test(c))
      const height = Number(r.printable_height)
      if (area.length < 3 || !Number.isFinite(height) || height <= 0) continue
      const named = String(([] as unknown[]).concat(r.default_print_profile ?? [])[0] ?? '').trim()
      const process = processes.has(named) ? named : undefined
      presets.push({ vendor, name, model, nozzle: String(Number(variant)), area, height, process })
    }
  }
  return { presets, brands }
}

/** Ids as Spoolmark has always made them, so saved choices keep working. */
function printerId(model: string): string {
  return model
    .toLowerCase()
    .replace(/\+/g, ' plus ')
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
}

function nozzleKey(n: string): number {
  return Number(n)
}

/** One slicer's presets for one printer model. */
function slicerPresets(model: string, list: Preset[]): CatalogSlicerPresets | null {
  const byNozzle = new Map<string, Preset[]>()
  for (const p of list) byNozzle.set(p.nozzle, [...(byNozzle.get(p.nozzle) ?? []), p])
  let nozzles = [...byNozzle.keys()]
  if (nozzles.some((n) => APP_NOZZLES.includes(n))) nozzles = nozzles.filter((n) => APP_NOZZLES.includes(n))
  nozzles.sort((a, b) => nozzleKey(a) - nozzleKey(b))
  if (!nozzles.length) return null
  // Several presets for one nozzle: prefer the plain "<model> <n> nozzle" one, else the shortest name.
  const pick = (n: string): Preset => {
    const ps = byNozzle.get(n)!
    return (
      ps.find((p) => p.name === `${model} ${n} nozzle`) ??
      [...ps].sort((a, b) => a.name.length - b.name.length || a.name.localeCompare(b.name))[0]
    )
  }
  const chosen = nozzles.map(pick)
  const main = chosen.find((p) => p.nozzle === '0.4') ?? chosen[0]
  const out: CatalogSlicerPresets = { area: main.area, height: main.height, nozzles: {} }
  for (const p of chosen) {
    const entry: CatalogSlicerPresets['nozzles'][string] = {}
    // Most presets are named "<model> <nozzle> nozzle"; only store the others.
    if (p.name !== `${model} ${p.nozzle} nozzle`) entry.name = p.name
    if (JSON.stringify(p.area) !== JSON.stringify(main.area)) entry.area = p.area
    if (p.height !== main.height) entry.height = p.height
    if (p.process) entry.process = p.process
    out.nozzles[p.nozzle] = entry
  }
  return out
}

function label(model: string, brand: string): string {
  return brand === 'Bambu Lab' ? model.replace(/^Bambu Lab /, 'Bambu ') : model
}

function build(sources: Record<Source, ReturnType<typeof machinePresets>>): CatalogPrinter[] {
  const models = new Map<string, { brand: string; perSlicer: Partial<Record<Source, Preset[]>> }>()
  for (const source of ['orca', 'bambu'] as const) {
    const { presets, brands } = sources[source]
    for (const p of presets) {
      const m = models.get(p.model) ?? { brand: brands.get(p.vendor) ?? p.vendor, perSlicer: {} }
      // Orca's vendor names win; Bambu Studio's are the same or a subset.
      if (source === 'orca') m.brand = brands.get(p.vendor) ?? p.vendor
      ;(m.perSlicer[source] ??= []).push(p)
      models.set(p.model, m)
    }
  }
  const printers: CatalogPrinter[] = []
  const ids = new Map<string, string>()
  for (const [model, m] of models) {
    const id = printerId(model)
    if (ids.has(id)) throw new Error(`Printer id ${id} is shared by "${ids.get(id)}" and "${model}"`)
    ids.set(id, model)
    const presets: CatalogPrinter['presets'] = {}
    for (const source of ['orca', 'bambu'] as const) {
      const list = m.perSlicer[source]
      const sp = list && slicerPresets(model, list)
      if (sp) presets[source] = sp
    }
    if (!presets.orca && !presets.bambu) continue
    printers.push({ id, brand: m.brand, label: label(model, m.brand), model, presets })
  }
  const collator = new Intl.Collator('en', { numeric: true, sensitivity: 'base' })
  return printers.sort((a, b) => collator.compare(a.brand, b.brand) || collator.compare(a.model, b.model))
}

function currentIds(): Set<string> {
  if (!existsSync(OUT)) return new Set()
  return new Set([...readFileSync(OUT, 'utf8').matchAll(/"id": ?"([^"]+)"/g)].map((m) => m[1]))
}

function render(printers: CatalogPrinter[], commits: Record<Source, string>): string {
  return `// Generated by scripts/update-printer-profiles.ts (npm run data:printers). Do not edit by hand.
// Source: printer system presets in OrcaSlicer ${commits.orca} and BambuStudio ${commits.bambu}
// (resources/profiles/<vendor>/machine).
import type { CatalogPrinter } from './printerCatalogTypes'

export const PRINTER_CATALOG_SOURCE = ${JSON.stringify({ orca: commits.orca, bambu: commits.bambu })}

export const PRINTER_CATALOG: CatalogPrinter[] = [
${printers.map((p) => `  ${JSON.stringify(p)},`).join('\n')}
]
`
}

function main() {
  const args = parseArgs(process.argv.slice(2))
  const tmp = mkdtempSync(join(tmpdir(), 'spoolmark-printers-'))
  try {
    const orca = checkout('orca', args.orca, tmp)
    const bambu = checkout('bambu', args.bambu, tmp)
    const sources = {
      orca: machinePresets(join(orca.dir, 'resources/profiles')),
      bambu: machinePresets(join(bambu.dir, 'resources/profiles')),
    }
    const printers = build(sources)
    const before = currentIds()
    const after = new Set(printers.map((p) => p.id))
    const added = [...after].filter((id) => !before.has(id))
    const removed = [...before].filter((id) => !after.has(id))
    const brands = new Set(printers.map((p) => p.brand))
    console.log(
      `${printers.length} printers from ${brands.size} brands ` +
        `(Orca ${orca.commit}: ${sources.orca.presets.length} presets, ` +
        `Bambu Studio ${bambu.commit}: ${sources.bambu.presets.length} presets); was ${before.size}.`,
    )
    if (added.length) console.log(`added (${added.length}): ${added.join(', ')}`)
    if (removed.length) console.log(`REMOVED (${removed.length}): ${removed.join(', ')}`)
    if (!args.force && before.size && printers.length < before.size * 0.8) {
      throw new Error(`Only ${printers.length} printers, down from ${before.size}. Not written; use --force to override.`)
    }
    if (args.dryRun) {
      console.log('Dry run: not written.')
      return
    }
    writeFileSync(OUT, render(printers, { orca: orca.commit, bambu: bambu.commit }))
    console.log(`wrote ${OUT}`)
  } finally {
    rmSync(tmp, { recursive: true, force: true })
  }
}

main()
