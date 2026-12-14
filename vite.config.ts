import react from '@vitejs/plugin-react'
import { execSync } from 'node:child_process'
import { defineConfig } from 'vite'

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

// https://vite.dev/config/
export default defineConfig({
  plugins: [react()],
  define: {
    __APP_COMMIT__: JSON.stringify(appCommit()),
  },
  optimizeDeps: {
    // WASM package — leave unbundled for correct manifold.wasm resolution.
    exclude: ['manifold-3d'],
  },
  assetsInclude: ['**/*.wasm'],
})
