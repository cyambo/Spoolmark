import react from '@vitejs/plugin-react'
import { execSync } from 'node:child_process'
import { readdirSync, readFileSync, writeFileSync } from 'node:fs'
import { createHash } from 'node:crypto'
import { join, relative, resolve, sep } from 'node:path'
import { defineConfig, type Plugin } from 'vite'
import { formatAppVersion } from './src/lib/appVersion.ts'
import { writeOfflineFiles } from './src/lib/offlineCopy.ts'

/** The commit the build comes from, shown in bug reports. */
function appCommit(): string {
  if (process.env.GITHUB_SHA) return process.env.GITHUB_SHA.slice(0, 7)
  try {
    return execSync('git rev-parse --short HEAD', { stdio: ['ignore', 'pipe', 'ignore'] })
      .toString()
      .trim()
  } catch {
    return 'dev'
  }
}

/** True when the build's commit carries the release tag v<version>. */
function isReleaseBuild(version: string): boolean {
  // The container build has no git history; the image workflow says so instead.
  if (process.env.SPOOLMARK_RELEASE === 'true') return true
  try {
    const tags = execSync('git tag --points-at HEAD', { stdio: ['ignore', 'pipe', 'ignore'] })
      .toString()
      .split('\n')
      .map((t) => t.trim())
    return tags.includes(`v${version}`)
  } catch {
    return false
  }
}

const packageVersion: string = JSON.parse(
  readFileSync(new URL('./package.json', import.meta.url), 'utf8'),
).version
const commit = appCommit()

/** Writes the built site's file list into its service worker (public/sw.js). */
function offlineCopy(): Plugin {
  let out = 'dist'
  return {
    name: 'spoolmark-offline-copy',
    apply: 'build',
    configResolved(config) {
      out = resolve(config.root, config.build.outDir)
    },
    // After public/ has been copied in.
    closeBundle() {
      const files = readdirSync(out, { recursive: true, withFileTypes: true })
        .filter((f) => f.isFile())
        .map((f) => relative(out, join(f.parentPath, f.name)).split(sep).join('/'))
        .sort()
      // Named by the contents, so any change to any file is a new copy.
      const hash = createHash('sha256')
      for (const f of files) hash.update(f).update(readFileSync(join(out, f)))
      const worker = join(out, 'sw.js')
      writeFileSync(worker, writeOfflineFiles(readFileSync(worker, 'utf8'), files, hash.digest('hex').slice(0, 12)))
    },
  }
}

// https://vite.dev/config/
export default defineConfig({
  plugins: [react(), offlineCopy()],
  define: {
    __APP_COMMIT__: JSON.stringify(commit),
    __APP_VERSION__: JSON.stringify(
      formatAppVersion(packageVersion, commit, isReleaseBuild(packageVersion)),
    ),
  },
  optimizeDeps: {
    // WASM package — leave unbundled for correct manifold.wasm resolution.
    exclude: ['manifold-3d'],
  },
  assetsInclude: ['**/*.wasm'],
  build: {
    rolldownOptions: {
      output: {
        // The libraries change far less often than the app, so they get chunks
        // of their own: after an update, a returning visitor's browser still
        // has them cached and downloads only the app's own code again. Only
        // three's core goes in its chunk; the loaders and exporters from
        // three/examples stay with the code that uses them, so the exporters
        // keep loading on first use.
        codeSplitting: {
          groups: [
            { name: 'react', test: /node_modules[\\/](react|react-dom|scheduler)[\\/]/ },
            { name: 'three', test: /node_modules[\\/](three[\\/]build|three-mesh-bvh)[\\/]/ },
            { name: 'react-three', test: /node_modules[\\/]@react-three[\\/]/ },
          ],
        },
      },
    },
  },
})
