/**
 * Loader + thin wrapper around the geometry-central log-map WASM module.
 *
 * Artifacts live in src/wasm/ (bundled via import.meta.url) and are mirrored
 * under public/logmap/ for static hosting / Workers.
 *
 * Licensing (geometry-central MIT, Eigen MPL-2.0 via EIGEN_MPL2_ONLY,
 * Emscripten MIT): see THIRD_PARTY_NOTICES.md and licenses/vendored/.
 */

/** 0 AffineLocal, 1 AffineAdaptive, 2 VectorHeat */
export type LogmapStrategy = 0 | 1 | 2

export const LOGMAP_AFFINE_LOCAL: LogmapStrategy = 0
export const LOGMAP_AFFINE_ADAPTIVE: LogmapStrategy = 1
export const LOGMAP_VECTOR_HEAT: LogmapStrategy = 2

export type LogmapModule = {
  _malloc: (n: number) => number
  _free: (p: number) => void
  _gc_compute_logmap: (
    positions: number,
    nVerts: number,
    faces: number,
    nFaces: number,
    seedVertex: number,
    outXY: number,
  ) => number
  _gc_compute_logmap_ex: (
    positions: number,
    nVerts: number,
    faces: number,
    nFaces: number,
    seedVertex: number,
    seedFace: number,
    b0: number,
    b1: number,
    b2: number,
    strategy: number,
    outXY: number,
  ) => number
  _gc_logmap_last_error: () => number
  HEAPF64: Float64Array
  HEAP32: Int32Array
  UTF8ToString: (ptr: number) => string
}

type CreateModule = (opts?: Record<string, unknown>) => Promise<LogmapModule>

let modulePromise: Promise<LogmapModule> | null = null

async function loadCreateModule(): Promise<CreateModule> {
  // Vite / Node ESM: resolve next to this package's wasm copy.
  const mod = await import('../wasm/logmap.js')
  return (mod.default ?? mod) as CreateModule
}

export function ensureLogmapModule(): Promise<LogmapModule> {
  if (!modulePromise) {
    modulePromise = loadCreateModule()
      .then((create) =>
        create({
          locateFile: (path: string) => {
            if (path.endsWith('.wasm')) {
              return new URL('../wasm/logmap.wasm', import.meta.url).href
            }
            return path
          },
        }),
      )
      .catch((err) => {
        modulePromise = null
        throw err
      })
  }
  return modulePromise
}

export type LogmapComputeResult = {
  ok: boolean
  /** Per-vertex tangent (x,y); NaN = invalid. Length nVerts*2. */
  xy: Float64Array
  strategy?: LogmapStrategy
  error?: string
}

export type LogmapSeed = {
  /** Submesh vertex seed (fallback / dominant corner). */
  seedVertex: number
  /** Submesh face (-1 = vertex-only). */
  seedFace?: number
  seedBary?: [number, number, number]
  strategy?: LogmapStrategy
}

/**
 * Run geometry-central log map on a compact manifold patch.
 * Callers must pass a welded, compact neighborhood (see logmapNeighborhood).
 */
export async function computeLogMapXY(
  positions: Float64Array,
  faces: Int32Array,
  nVerts: number,
  nFaces: number,
  seed: number | LogmapSeed,
): Promise<LogmapComputeResult> {
  const opts: LogmapSeed =
    typeof seed === 'number'
      ? { seedVertex: seed, seedFace: -1, strategy: LOGMAP_AFFINE_LOCAL }
      : seed
  const seedVertex = opts.seedVertex
  const seedFace = opts.seedFace ?? -1
  const [b0, b1, b2] = opts.seedBary ?? [1, 0, 0]
  const strategy = opts.strategy ?? LOGMAP_AFFINE_LOCAL

  const M = await ensureLogmapModule()
  const posPtr = M._malloc(positions.byteLength)
  const facePtr = M._malloc(faces.byteLength)
  const outPtr = M._malloc(nVerts * 2 * 8)
  try {
    M.HEAPF64.set(positions, posPtr >> 3)
    M.HEAP32.set(faces, facePtr >> 2)
    let rc: number
    try {
      if (typeof M._gc_compute_logmap_ex === 'function') {
        rc = M._gc_compute_logmap_ex(
          posPtr,
          nVerts,
          facePtr,
          nFaces,
          seedVertex,
          seedFace,
          b0,
          b1,
          b2,
          strategy,
          outPtr,
        )
      } else {
        // Older wasm artifact without _ex — vertex AffineLocal only.
        rc = M._gc_compute_logmap(posPtr, nVerts, facePtr, nFaces, seedVertex, outPtr)
      }
    } catch (e) {
      // Aborts poison the heap — drop the module so the next call reloads.
      modulePromise = null
      return { ok: false, xy: new Float64Array(0), error: String(e) }
    }
    const error = M.UTF8ToString(M._gc_logmap_last_error())
    if (rc !== 0) {
      return { ok: false, xy: new Float64Array(0), error: error || `rc=${rc}` }
    }
    // Re-read HEAPF64 after the call — the module may have grown memory.
    const xy = M.HEAPF64.slice(outPtr >> 3, (outPtr >> 3) + nVerts * 2)
    return { ok: true, xy, strategy }
  } finally {
    try {
      M._free(posPtr)
      M._free(facePtr)
      M._free(outPtr)
    } catch {
      // Heap may be poisoned after an in-module abort; drop the module cache.
      modulePromise = null
    }
  }
}

/** Fraction of verts with finite logmap coords inside a radius. */
export function logmapCoverage(xy: Float64Array, radius: number): number {
  const n = xy.length / 2
  if (n <= 0) return 0
  let ok = 0
  for (let i = 0; i < n; i++) {
    const lx = xy[i * 2]
    const ly = xy[i * 2 + 1]
    if (!Number.isFinite(lx) || !Number.isFinite(ly)) continue
    if (Math.hypot(lx, ly) <= radius) ok++
  }
  return ok / n
}
