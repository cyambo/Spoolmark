declare const createLogmapModule: (opts?: Record<string, unknown>) => Promise<{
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
}>

export default createLogmapModule
