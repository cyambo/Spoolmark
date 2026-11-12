#!/usr/bin/env node
/**
 * Fail if production dependencies use licenses outside the allowlist.
 * JSZip is dual-licensed MIT OR GPL-3.0-or-later; Spoolmark elects MIT.
 */
import { createRequire } from 'node:module'
import { readFileSync, existsSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'

const root = join(dirname(fileURLToPath(import.meta.url)), '..')
const require = createRequire(import.meta.url)

const ALLOWED = new Set([
  'MIT',
  'Apache-2.0',
  'ISC',
  'BSD-2-Clause',
  'BSD-3-Clause',
  '0BSD',
  'BlueOak-1.0.0',
  'CC0-1.0',
  'Unlicense',
  'Python-2.0',
  '(MIT OR GPL-3.0-or-later)', // JSZip — MIT elected in THIRD_PARTY_NOTICES.md
  '(MIT AND Zlib)', // pako
  'MIT*',
])

const BLOCKED_SUBSTRINGS = ['GPL-3.0', 'AGPL', 'LGPL', 'SSPL', 'BUSL', 'Commons-Clause']

function normalizeLicense(raw) {
  if (raw == null) return null
  if (typeof raw === 'string') return raw
  if (Array.isArray(raw)) return raw.map((x) => (typeof x === 'string' ? x : x.type)).join(' OR ')
  if (typeof raw === 'object' && raw.type) return raw.type
  return String(raw)
}

function licenseFromFile(pkgDir) {
  for (const name of ['LICENSE', 'LICENSE.md', 'LICENSE.txt', 'LICENSE.markdown']) {
    const p = join(pkgDir, name)
    if (!existsSync(p)) continue
    const text = readFileSync(p, 'utf8').slice(0, 200)
    if (/^\s*MIT License/i.test(text) || /Permission is hereby granted, free of charge/i.test(text)) {
      return 'MIT'
    }
    if (/Apache License/i.test(text)) return 'Apache-2.0'
    if (/BSD[ -]3[ -]Clause/i.test(text)) return 'BSD-3-Clause'
    if (/BSD[ -]2[ -]Clause/i.test(text)) return 'BSD-2-Clause'
    if (/ISC License/i.test(text)) return 'ISC'
  }
  return null
}

function resolvePkgJson(name) {
  const direct = join(root, 'node_modules', name, 'package.json')
  if (existsSync(direct)) return direct
  try {
    return require.resolve(join(name, 'package.json'), { paths: [root] })
  } catch {
    try {
      const entry = require.resolve(name, { paths: [root] })
      let dir = dirname(entry)
      while (dir.startsWith(root) && dir !== root) {
        const candidate = join(dir, 'package.json')
        if (existsSync(candidate)) return candidate
        const parent = dirname(dir)
        if (parent === dir) break
        dir = parent
      }
    } catch {
      // Optional / platform package not present on this host.
    }
    return null
  }
}

function walkDeps(name, versionRange, seen, out) {
  const key = name
  if (seen.has(key)) return
  seen.add(key)
  const pkgPath = resolvePkgJson(name)
  if (!pkgPath) return
  const pkg = JSON.parse(readFileSync(pkgPath, 'utf8'))
  const dir = dirname(pkgPath)
  const license =
    normalizeLicense(pkg.license ?? pkg.licenses) || licenseFromFile(dir) || '(missing)'
  out.push({
    name: pkg.name || name,
    version: pkg.version,
    license,
    path: dir,
  })
  for (const [dep, range] of Object.entries(pkg.dependencies || {})) {
    walkDeps(dep, range, seen, out)
  }
}

const pkg = JSON.parse(readFileSync(join(root, 'package.json'), 'utf8'))
const seen = new Set()
const packages = []
for (const name of Object.keys(pkg.dependencies || {})) {
  walkDeps(name, pkg.dependencies[name], seen, packages)
}

const failures = []
for (const p of packages) {
  const lic = p.license
  if (ALLOWED.has(lic)) continue
  // Dual / compound expressions already allowlisted when exact; otherwise block copyleft tokens
  // unless the whole expression is allowlisted.
  const blocked = BLOCKED_SUBSTRINGS.some((b) => lic.includes(b) && !ALLOWED.has(lic))
  if (blocked || !ALLOWED.has(lic)) {
    failures.push(`${p.name}@${p.version}: ${lic}`)
  }
}

// Sharp must be the local stub (no LGPL libvips).
const sharpPkgPath = join(root, 'node_modules', 'sharp', 'package.json')
if (existsSync(sharpPkgPath)) {
  const sharpPkg = JSON.parse(readFileSync(sharpPkgPath, 'utf8'))
  const stubMarker = sharpPkg.description?.includes('No-op stub')
  if (!stubMarker) {
    failures.push(
      `sharp@${sharpPkg.version}: expected licenses/stubs/sharp-stub override (avoid LGPL libvips)`,
    )
  }
}

if (existsSync(join(root, 'node_modules', '@img', 'sharp-libvips-linux-x64'))) {
  failures.push('@img/sharp-libvips-*: LGPL package present; sharp stub override is not applied')
}

console.log(`Checked ${packages.length} production packages.`)

const jszip = packages.find((p) => p.name === 'jszip')
if (jszip) {
  console.log(`JSZip ${jszip.version}: dual-licensed; Spoolmark elects MIT (see THIRD_PARTY_NOTICES.md).`)
}

// Vendored log-map WASM must keep attribution + MPL2 source offer texts in-tree.
const logmapWasm = join(root, 'src', 'wasm', 'logmap.wasm')
if (existsSync(logmapWasm)) {
  const required = [
    'licenses/vendored/geometry-central/LICENSE',
    'licenses/vendored/eigen/COPYING.MPL2',
    'licenses/vendored/eigen/COPYING.BSD',
    'licenses/vendored/eigen/COPYING.README',
    'licenses/vendored/emscripten/LICENSE',
    'public/licenses/geometry-central-LICENSE',
    'public/licenses/eigen-COPYING.MPL2',
    'public/licenses/eigen-COPYING.BSD',
    'public/licenses/eigen-COPYING.README',
    'public/licenses/emscripten-LICENSE',
    'THIRD_PARTY_NOTICES.md',
    'public/THIRD_PARTY_NOTICES.md',
  ]
  for (const rel of required) {
    if (!existsSync(join(root, rel))) {
      failures.push(`logmap.wasm present but missing attribution file: ${rel}`)
    }
  }
  const noticesPath = join(root, 'THIRD_PARTY_NOTICES.md')
  if (existsSync(noticesPath)) {
    const notices = readFileSync(noticesPath, 'utf8')
    for (const needle of ['geometry-central', 'Eigen', 'Emscripten', 'MPL-2.0', 'EIGEN_MPL2_ONLY']) {
      if (!notices.includes(needle)) {
        failures.push(`THIRD_PARTY_NOTICES.md missing required vendored attribution mention: ${needle}`)
      }
    }
  }
  if (!failures.some((f) => f.includes('logmap.wasm') || f.includes('THIRD_PARTY_NOTICES'))) {
    console.log('Vendored logmap.wasm attribution files present.')
  }
}

if (failures.length) {
  console.error('License policy violations:')
  for (const f of failures) console.error(`  - ${f}`)
  process.exit(1)
}

console.log('All production dependency licenses are within policy.')
