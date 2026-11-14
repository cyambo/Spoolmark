#!/usr/bin/env node
/**
 * Generate THIRD_PARTY_NOTICES.md for packages shipped in the Spoolmark browser build,
 * and copy Apache-2.0 license texts into public/licenses/.
 */
import { build } from 'vite'
import { createRequire } from 'node:module'
import {
  copyFileSync,
  mkdirSync,
  readFileSync,
  writeFileSync,
  existsSync,
} from 'node:fs'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'

const root = join(dirname(fileURLToPath(import.meta.url)), '..')
const require = createRequire(import.meta.url)

const LICENSE_CANDIDATES = [
  'LICENSE',
  'LICENSE.md',
  'LICENSE.txt',
  'LICENSE.markdown',
  'LICENCE',
  'COPYING',
]

function pkgRoot(name) {
  const direct = join(root, 'node_modules', name)
  if (existsSync(join(direct, 'package.json'))) return direct
  try {
    return dirname(require.resolve(join(name, 'package.json'), { paths: [root] }))
  } catch {
    // Packages that omit package.json from "exports" still live under node_modules.
    const entry = require.resolve(name, { paths: [root] })
    let dir = dirname(entry)
    while (dir.startsWith(root) && dir !== root) {
      if (existsSync(join(dir, 'package.json'))) return dir
      const parent = dirname(dir)
      if (parent === dir) break
      dir = parent
    }
    throw new Error(`Could not locate package root for ${name}`)
  }
}

function readLicenseFile(dir) {
  for (const name of LICENSE_CANDIDATES) {
    const p = join(dir, name)
    if (existsSync(p)) return { name, text: readFileSync(p, 'utf8') }
  }
  return null
}

function normalizeLicense(raw) {
  if (raw == null) return '(missing)'
  if (typeof raw === 'string') return raw
  if (Array.isArray(raw)) return raw.map((x) => (typeof x === 'string' ? x : x.type)).join(' OR ')
  if (typeof raw === 'object' && raw.type) return raw.type
  return String(raw)
}

function authorOf(pkg) {
  if (typeof pkg.author === 'string') return pkg.author
  if (pkg.author?.name) {
    return pkg.author.email ? `${pkg.author.name} <${pkg.author.email}>` : pkg.author.name
  }
  if (Array.isArray(pkg.contributors) && pkg.contributors.length) {
    return pkg.contributors
      .map((c) => (typeof c === 'string' ? c : c.name))
      .filter(Boolean)
      .join(', ')
  }
  return ''
}

async function collectBundledPackageNames() {
  const names = new Set()
  await build({
    configFile: join(root, 'vite.config.ts'),
    logLevel: 'error',
    build: {
      write: false,
      rollupOptions: {
        plugins: [
          {
            name: 'collect-bundled',
            moduleParsed(info) {
              if (!info.id.includes('node_modules')) return
              const parts = info.id.split('node_modules/')
              const rest = parts[parts.length - 1]
              if (rest.startsWith('@')) {
                const [scope, pkg] = rest.split('/')
                names.add(`${scope}/${pkg}`)
              } else {
                names.add(rest.split('/')[0])
              }
            },
          },
        ],
      },
    },
  })
  return [...names].sort()
}

const bundled = await collectBundledPackageNames()
const rows = []
for (const name of bundled) {
  const dir = pkgRoot(name)
  const pkg = JSON.parse(readFileSync(join(dir, 'package.json'), 'utf8'))
  const license = normalizeLicense(pkg.license ?? pkg.licenses)
  const licenseFile = readLicenseFile(dir)
  rows.push({
    name: pkg.name || name,
    version: pkg.version,
    license,
    author: authorOf(pkg),
    homepage: pkg.homepage || (typeof pkg.repository === 'string' ? pkg.repository : pkg.repository?.url) || '',
    licenseFile,
  })
}

mkdirSync(join(root, 'public', 'licenses'), { recursive: true })

const apacheTemplate = join(root, 'licenses', 'Apache-2.0.txt')
if (existsSync(apacheTemplate)) {
  copyFileSync(apacheTemplate, join(root, 'public', 'licenses', 'Apache-2.0.txt'))
}

// Ship full Apache-2.0 texts for Apache packages in the browser bundle.
for (const row of rows.filter((r) => String(r.license).includes('Apache-2.0'))) {
  if (!row.licenseFile) continue
  const safe = row.name.replaceAll('/', '__')
  copyFileSync(
    join(pkgRoot(row.name), row.licenseFile.name),
    join(root, 'public', 'licenses', `${safe}-${row.licenseFile.name}`),
  )
}

/** Non-npm artifacts shipped in dist/ (geometry-central log-map WASM stack). */
const VENDORED_WASM = [
  {
    id: 'geometry-central',
    title: 'geometry-central (log-map WASM)',
    license: 'MIT',
    homepage: 'https://geometry-central.net/',
    source: 'https://github.com/nmwsharp/geometry-central',
    notice:
      'Compiled into `src/wasm/logmap.wasm` / `public/logmap/logmap.wasm` for sticker UV charts (`AffineLocal` / `AffineAdaptive` / `VectorHeat`, vertex or face seeds via `gc_compute_logmap_ex`). Spoolmark overlays `positive_definite_solvers.cpp` so the build uses Eigen’s MPL2 ConjugateGradient API instead of LGPL SimplicialLDLT.',
    files: [
      {
        src: join(root, 'licenses', 'vendored', 'geometry-central', 'LICENSE'),
        destName: 'geometry-central-LICENSE',
        summary: 'LICENSE',
      },
    ],
  },
  {
    id: 'eigen',
    title: 'Eigen 3.3.9 (headers used by geometry-central)',
    license: 'MPL-2.0 (primary); some files BSD-3-Clause',
    homepage: 'https://eigen.tuxfamily.org/',
    source: 'https://gitlab.com/libeigen/eigen/-/tree/3.3.9',
    notice:
      'Header-only linear algebra compiled into `logmap.wasm`. Spoolmark builds with `-DEIGEN_MPL2_ONLY` so LGPL Eigen modules are not included. MPL-2.0 Covered Software source is available at the Eigen 3.3.9 tag linked above; Spoolmark does not modify Eigen’s Covered Software source files.',
    files: [
      {
        src: join(root, 'licenses', 'vendored', 'eigen', 'COPYING.README'),
        destName: 'eigen-COPYING.README',
        summary: 'COPYING.README',
      },
      {
        src: join(root, 'licenses', 'vendored', 'eigen', 'COPYING.MPL2'),
        destName: 'eigen-COPYING.MPL2',
        summary: 'COPYING.MPL2',
      },
      {
        src: join(root, 'licenses', 'vendored', 'eigen', 'COPYING.BSD'),
        destName: 'eigen-COPYING.BSD',
        summary: 'COPYING.BSD',
      },
    ],
  },
  {
    id: 'emscripten',
    title: 'Emscripten runtime (logmap.js glue)',
    license: 'MIT OR NCSA',
    homepage: 'https://emscripten.org/',
    source: 'https://github.com/emscripten-core/emscripten',
    notice:
      'The generated `logmap.js` loader includes Emscripten’s JavaScript runtime. Spoolmark elects the MIT terms from Emscripten’s dual MIT/NCSA license.',
    files: [
      {
        src: join(root, 'licenses', 'vendored', 'emscripten', 'LICENSE'),
        destName: 'emscripten-LICENSE',
        summary: 'LICENSE',
      },
    ],
  },
]

for (const component of VENDORED_WASM) {
  for (const file of component.files) {
    if (!existsSync(file.src)) {
      throw new Error(`Missing vendored license text: ${file.src}`)
    }
    copyFileSync(file.src, join(root, 'public', 'licenses', file.destName))
  }
}

const lines = []
lines.push('# Third-party notices')
lines.push('')
lines.push('Spoolmark is MIT-licensed (see [`LICENSE`](LICENSE)). This file lists third-party')
lines.push('software **included in the browser production build** (`dist/`), with copyright and')
lines.push('license information required by those licenses.')
lines.push('')
lines.push('Generated by `npm run licenses:generate`. Do not edit by hand.')
lines.push('')
lines.push('## License elections')
lines.push('')
lines.push('- **JSZip** is dual-licensed under the MIT License *or* GPL-3.0-or-later.')
lines.push('  Spoolmark uses JSZip **under the MIT License** only.')
lines.push('- **pako** (zlib port, bundled inside JSZip’s browser build) is MIT; JSZip’s own')
lines.push('  header attributes it as MIT.')
lines.push('')
lines.push('## Install-time note (not shipped in `dist/`)')
lines.push('')
lines.push('`manifold-3d` declares Node tooling dependencies that would otherwise pull in')
lines.push('`sharp` and LGPL-licensed libvips platform binaries. Spoolmark overrides `sharp`')
lines.push('with the MIT no-op stub in `licenses/stubs/sharp-stub` because only the')
lines.push('browser WASM entry of Manifold is used. Build-time tools such as Vite’s')
lines.push('`lightningcss` (MPL-2.0) are not redistributed in `dist/`.')
lines.push('')
lines.push('## Vendored native / WASM (not on npm)')
lines.push('')
lines.push('These components ship as checked-in binaries under `src/wasm/` and')
lines.push('`public/logmap/` (and land in `dist/assets/` after `vite build`). Full license')
lines.push('texts are also copied to [`public/licenses/`](public/licenses/).')
lines.push('')

for (const component of VENDORED_WASM) {
  lines.push(`### ${component.title}`)
  lines.push('')
  lines.push(`- License: ${component.license}`)
  lines.push(`- Homepage: ${component.homepage}`)
  lines.push(`- Source: ${component.source}`)
  lines.push(`- ${component.notice}`)
  lines.push('')
  for (const file of component.files) {
    const text = readFileSync(file.src, 'utf8')
    lines.push('<details>')
    lines.push(`<summary>${file.summary}</summary>`)
    lines.push('')
    lines.push('```')
    lines.push(text.trimEnd())
    lines.push('```')
    lines.push('')
    lines.push('</details>')
    lines.push('')
  }
}

lines.push('## Bundled packages')
lines.push('')

for (const row of rows) {
  lines.push(`### ${row.name}@${row.version}`)
  lines.push('')
  lines.push(`- License: ${row.license}${row.name === 'jszip' ? ' (MIT elected)' : ''}`)
  if (row.author) lines.push(`- Copyright / authors: ${row.author}`)
  if (row.homepage) lines.push(`- Homepage: ${row.homepage}`)
  lines.push('')
  if (row.licenseFile) {
    lines.push('<details>')
    lines.push(`<summary>${row.licenseFile.name}</summary>`)
    lines.push('')
    lines.push('```')
    lines.push(row.licenseFile.text.trimEnd())
    lines.push('```')
    lines.push('')
    lines.push('</details>')
    lines.push('')
  } else if (String(row.license).includes('Apache-2.0')) {
    lines.push('No LICENSE file was packaged with this npm module; Apache-2.0 terms apply as')
    lines.push('declared in its `package.json`. See [`public/licenses/Apache-2.0.txt`](public/licenses/Apache-2.0.txt)')
    lines.push('and https://www.apache.org/licenses/LICENSE-2.0')
    lines.push('')
  } else {
    lines.push('_No LICENSE file was packaged with this npm module; see the SPDX expression above._')
    lines.push('')
  }
}

const outPath = join(root, 'THIRD_PARTY_NOTICES.md')
writeFileSync(outPath, lines.join('\n') + '\n')
writeFileSync(join(root, 'public', 'THIRD_PARTY_NOTICES.md'), lines.join('\n') + '\n')
console.log(`Wrote ${outPath} (${rows.length} packages) and public/THIRD_PARTY_NOTICES.md`)
