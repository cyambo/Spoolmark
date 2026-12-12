#!/usr/bin/env -S npx tsx
/**
 * Refresh public/data/filamentcolors-swatches.json from the FilamentColors.xyz
 * public API (CC BY 4.0 — attribution is written into the file and must stay).
 *
 *   npm run data:filamentcolors
 *   npm run data:filamentcolors -- --dry-run
 *   npm run data:filamentcolors -- --base-url http://localhost:8787 --delay-ms 0
 *
 * Pages politely (one request at a time, --delay-ms between pages) and refuses
 * to overwrite the bundled snapshot if the result looks wrong (HTML challenge
 * page, or far fewer swatches than the current file) unless --force is given.
 */
import { existsSync, readFileSync, writeFileSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'
import {
  FILAMENTCOLORS_ATTRIBUTION,
  FILAMENTCOLORS_LICENSE,
  FILAMENTCOLORS_SITE,
  parseFilamentColorsSwatch,
  type FilamentColorsSwatch,
} from '../src/lib/filamentColors'

const root = join(dirname(fileURLToPath(import.meta.url)), '..')

type Args = {
  baseUrl: string
  out: string
  delayMs: number
  pageSize: number
  dryRun: boolean
  force: boolean
}

function parseArgs(argv: string[]): Args {
  const args: Args = {
    baseUrl: FILAMENTCOLORS_SITE,
    out: join(root, 'public/data/filamentcolors-swatches.json'),
    delayMs: 1000,
    pageSize: 100,
    dryRun: false,
    force: false,
  }
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i]
    const next = () => {
      const v = argv[++i]
      if (v == null) throw new Error(`${a} needs a value`)
      return v
    }
    if (a === '--base-url') args.baseUrl = next().replace(/\/+$/, '')
    else if (a === '--out') args.out = next()
    else if (a === '--delay-ms') args.delayMs = Math.max(0, Number(next()))
    else if (a === '--page-size') args.pageSize = Math.max(1, Math.min(500, Number(next())))
    else if (a === '--dry-run') args.dryRun = true
    else if (a === '--force') args.force = true
    else if (a === '--help' || a === '-h') {
      console.log(readFileSync(fileURLToPath(import.meta.url), 'utf8').split('*/')[0])
      process.exit(0)
    } else throw new Error(`Unknown argument: ${a}`)
  }
  return args
}

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms))

async function getJson(url: string): Promise<unknown> {
  let lastErr: unknown
  for (let attempt = 0; attempt < 4; attempt++) {
    if (attempt) await sleep(1000 * 2 ** attempt)
    try {
      const res = await fetch(url, {
        headers: {
          Accept: 'application/json',
          'User-Agent': 'Spoolmark snapshot script',
        },
      })
      const type = res.headers.get('content-type') ?? ''
      if (res.status === 429 || res.status >= 500) {
        lastErr = new Error(`${url} → HTTP ${res.status}`)
        continue
      }
      if (!res.ok) throw new Error(`${url} → HTTP ${res.status}`)
      if (!type.includes('json')) {
        throw new Error(
          `${url} returned ${type || 'no content-type'}, not JSON — likely a Cloudflare challenge. ` +
            'Try again later or from another network.',
        )
      }
      return await res.json()
    } catch (err) {
      lastErr = err
      if (err instanceof Error && /not JSON|HTTP 4\d\d/.test(err.message)) throw err
    }
  }
  throw lastErr
}

type ApiPage = { count?: number; next?: string | null; results?: unknown[] }

async function fetchAll(args: Args): Promise<FilamentColorsSwatch[]> {
  const byId = new Map<number, FilamentColorsSwatch>()
  let url: string | null = `${args.baseUrl}/api/swatch/?page_size=${args.pageSize}`
  let page = 0
  let skipped = 0
  while (url) {
    if (page > 0 && args.delayMs) await sleep(args.delayMs)
    page += 1
    const body = (await getJson(url)) as ApiPage | unknown[]
    const rows = Array.isArray(body) ? body : body.results ?? []
    for (const row of rows) {
      const s = parseFilamentColorsSwatch(row as Parameters<typeof parseFilamentColorsSwatch>[0])
      if (s) byId.set(s.id, s)
      else skipped += 1
    }
    const total = Array.isArray(body) ? rows.length : body.count
    process.stderr.write(`page ${page}: ${byId.size}${total ? `/${total}` : ''} swatches\n`)
    url = Array.isArray(body) ? null : body.next ?? null
    if (page > 1000) throw new Error('More than 1000 pages — stopping')
  }
  if (skipped) process.stderr.write(`skipped ${skipped} swatches without a valid hex\n`)
  return [...byId.values()].sort((a, b) => a.id - b.id)
}

async function main() {
  const args = parseArgs(process.argv.slice(2))
  const swatches = await fetchAll(args)

  const previous = existsSync(args.out)
    ? ((JSON.parse(readFileSync(args.out, 'utf8')) as { count?: number }).count ?? 0)
    : 0
  if (!args.force && previous && swatches.length < previous * 0.8) {
    throw new Error(
      `Only ${swatches.length} swatches (current snapshot has ${previous}). ` +
        'Not overwriting — rerun with --force if this is expected.',
    )
  }

  const snapshot = {
    source: FILAMENTCOLORS_SITE,
    license: 'CC BY 4.0',
    licenseUrl: FILAMENTCOLORS_LICENSE,
    attribution: FILAMENTCOLORS_ATTRIBUTION,
    fetchedAt: new Date().toISOString(),
    note:
      'Bundled snapshot for offline / Cloudflare-safe search. td is FilamentColors transmission ' +
      'distance in mm (HueForge scale, clamped at 100); Spoolmark imports it as approximate TD. ' +
      'Regenerate with npm run data:filamentcolors.',
    count: swatches.length,
    swatches: swatches.map((s) => ({
      id: s.id,
      slug: s.slug,
      manufacturer: s.manufacturer,
      colorName: s.colorName,
      filamentType: s.filamentType,
      hex: s.hex,
      td: s.td,
    })),
  }

  const withTd = swatches.filter((s) => s.td != null).length
  const summary = `${swatches.length} swatches (${withTd} with TD), was ${previous || 'none'}`
  if (args.dryRun) {
    console.log(`Dry run: ${summary}. Not written.`)
    return
  }
  writeFileSync(args.out, JSON.stringify(snapshot))
  console.log(`Wrote ${args.out}: ${summary}`)
}

main().catch((err) => {
  console.error(err instanceof Error ? err.message : err)
  process.exit(1)
})
