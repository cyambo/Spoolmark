/**
 * Patterns over the whole model. Each is a solid pattern in model space: a
 * point is on a mark or not wherever the surface is, so there are no seams and
 * any shape takes it.
 */
export const MODEL_PATTERNS = [
  { kind: 'stripes', label: 'Stripes' },
  { kind: 'checker', label: 'Checks' },
  { kind: 'dots', label: 'Dots' },
  { kind: 'camo', label: 'Camo' },
] as const

export type ModelPatternKind = (typeof MODEL_PATTERNS)[number]['kind']

export interface ModelPattern {
  kind: ModelPatternKind
  /** Size of one repeat (mm). */
  sizeMm: number
}

export const MODEL_PATTERN_MIN_MM = 2
export const MODEL_PATTERN_MAX_MM = 100
export const DEFAULT_MODEL_PATTERN_MM = 10

export function isModelPatternKind(v: unknown): v is ModelPatternKind {
  return MODEL_PATTERNS.some((p) => p.kind === v)
}

/** A number 0 … 1 for a lattice point, the same on every run. */
function hash(i: number, j: number, k: number): number {
  let h = Math.imul(i, 374761393) ^ Math.imul(j, 668265263) ^ Math.imul(k, 2147483647)
  h = Math.imul(h ^ (h >>> 13), 1274126177)
  return ((h ^ (h >>> 16)) >>> 0) / 4294967296
}

/** Smooth random blobs, 0 … 1. */
function noise(x: number, y: number, z: number): number {
  const [i, j, k] = [Math.floor(x), Math.floor(y), Math.floor(z)]
  const ease = (t: number) => t * t * (3 - 2 * t)
  const [u, v, w] = [ease(x - i), ease(y - j), ease(z - k)]
  const mix = (a: number, b: number, t: number) => a + (b - a) * t
  const plane = (dz: number) =>
    mix(
      mix(hash(i, j, k + dz), hash(i + 1, j, k + dz), u),
      mix(hash(i, j + 1, k + dz), hash(i + 1, j + 1, k + dz), u),
      v,
    )
  return mix(plane(0), plane(1), w)
}

/** Faces usually sit on round numbers: the pattern's cells are set off them. */
const OFF = 0.185

/** Whether a point of the model is on one of the pattern's marks. */
export function patternMarks({ kind, sizeMm }: ModelPattern, x: number, y: number, z: number): boolean {
  const s = sizeMm
  if (kind === 'stripes') {
    // Slanted planes, so they show on tops and sides alike.
    const t = (x + y + z) / (Math.sqrt(3) * s) + OFF
    return t - Math.floor(t) < 0.5
  }
  if (kind === 'checker') {
    const cell = (v: number) => Math.floor((2 * v) / s + OFF * 2)
    return ((cell(x) + cell(y) + cell(z)) & 1) !== 0
  }
  if (kind === 'camo') {
    return noise(x / (s * 0.6), y / (s * 0.6), z / (s * 0.6)) > 0.55
  }
  // Dots: balls on a body-centered lattice, so that every flat face cuts some.
  const near = (shift: number) => {
    const d = (v: number) => {
      const t = v / s + OFF + shift
      return t - Math.round(t)
    }
    return d(x) ** 2 + d(y) ** 2 + d(z) ** 2
  }
  return Math.min(near(0), near(0.5)) < 0.36 ** 2
}
