import react from '@vitejs/plugin-react'
import { execSync } from 'node:child_process'
import { readFileSync } from 'node:fs'
import { defineConfig } from 'vite'
import { formatAppVersion } from './src/lib/appVersion.ts'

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

// https://vite.dev/config/
export default defineConfig({
  plugins: [react()],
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
})
