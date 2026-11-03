import react from '@vitejs/plugin-react'
import { defineConfig } from 'vite'

// https://vite.dev/config/
export default defineConfig({
  plugins: [react()],
  optimizeDeps: {
    // WASM package — leave unbundled for correct manifold.wasm resolution.
    exclude: ['manifold-3d'],
  },
  assetsInclude: ['**/*.wasm'],
})
