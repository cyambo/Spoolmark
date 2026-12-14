/// <reference types="vite/client" />

declare module 'manifold-3d/manifold.wasm?url' {
  const url: string
  export default url
}

/** Short commit hash the app was built from (vite.config.ts), or "dev". */
declare const __APP_COMMIT__: string
