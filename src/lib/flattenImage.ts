/**
 * Flat colours with hard edges, for logo-style art: every pixel ends up
 * either fully clear or fully opaque in one of the image's main colours.
 *
 * Anti-aliased edges are half-transparent, or a blend of the two colours
 * either side. Matched pixel by pixel they print as a muddy third colour (in
 * filament mode often the object filament itself), and in standard mode they
 * leave a see-through fringe. Flattening snaps them to one side.
 */

type Rgb = [number, number, number]

export type FlattenOptions = {
  /** Alpha (0–255) from which a pixel is kept, as opaque. Default 128. */
  alphaCutoff?: number
  /** Most colours to look for before blends and specks are merged. Default 16. */
  maxColors?: number
  /** Colours covering less than this share of the opaque pixels merge away. Default 0.01. */
  minShare?: number
  /** A colour this close (RGB distance) to the line between two bigger ones is a blend of them. Default 28. */
  blendDistance?: number
  /** Colours this close (RGB distance) to a bigger one merge into it. Default 36. */
  mergeDistance?: number
}

const dist2 = (a: Rgb, b: Rgb) => (a[0] - b[0]) ** 2 + (a[1] - b[1]) ** 2 + (a[2] - b[2]) ** 2

/** Distance from p to the segment a–b. */
function distToSegment(p: Rgb, a: Rgb, b: Rgb): number {
  const ab: Rgb = [b[0] - a[0], b[1] - a[1], b[2] - a[2]]
  const len2 = ab[0] ** 2 + ab[1] ** 2 + ab[2] ** 2
  if (len2 === 0) return Math.sqrt(dist2(p, a))
  let t = ((p[0] - a[0]) * ab[0] + (p[1] - a[1]) * ab[1] + (p[2] - a[2]) * ab[2]) / len2
  t = Math.max(0, Math.min(1, t))
  return Math.sqrt(dist2(p, [a[0] + ab[0] * t, a[1] + ab[1] * t, a[2] + ab[2] * t]))
}

function nearest(c: Rgb, palette: Rgb[]): number {
  let best = 0
  let bestD = Infinity
  for (let i = 0; i < palette.length; i++) {
    const d = dist2(c, palette[i]!)
    if (d < bestD) {
      bestD = d
      best = i
    }
  }
  return best
}

/**
 * The image's main colours: k-means over the opaque pixels, then blends
 * (colours on the line between two bigger ones), near-duplicates and specks
 * merged away. Biggest first.
 */
export function mainColors(
  data: ArrayLike<number>,
  alphaCutoff: number,
  options: Pick<FlattenOptions, 'maxColors' | 'minShare' | 'blendDistance' | 'mergeDistance'> = {},
): Rgb[] {
  const maxColors = options.maxColors ?? 16
  const minShare = options.minShare ?? 0.01
  const blendDistance = options.blendDistance ?? 28
  const mergeDistance = options.mergeDistance ?? 36

  // Up to ~40k opaque pixels, evenly spread.
  const opaque = Math.floor(data.length / 4)
  const step = Math.max(1, Math.floor(opaque / 40000))
  const samples: Rgb[] = []
  for (let i = 0; i < opaque; i += step) {
    const o = i * 4
    if (data[o + 3]! >= alphaCutoff) samples.push([data[o]!, data[o + 1]!, data[o + 2]!])
  }
  if (!samples.length) return []

  // k-means, seeded farthest-first (deterministic).
  const centres: Rgb[] = [samples[0]!]
  const nearestD = samples.map((s) => dist2(s, centres[0]!))
  while (centres.length < maxColors) {
    let far = 0
    for (let i = 1; i < samples.length; i++) if (nearestD[i]! > nearestD[far]!) far = i
    if (nearestD[far]! < 4) break
    centres.push(samples[far]!)
    for (let i = 0; i < samples.length; i++) nearestD[i] = Math.min(nearestD[i]!, dist2(samples[i]!, samples[far]!))
  }
  const counts = new Array<number>(centres.length).fill(0)
  for (let iter = 0; iter < 12; iter++) {
    const sums = centres.map(() => [0, 0, 0])
    counts.fill(0)
    for (const s of samples) {
      const k = nearest(s, centres)
      sums[k]![0] += s[0]
      sums[k]![1] += s[1]
      sums[k]![2] += s[2]
      counts[k]!++
    }
    for (let k = 0; k < centres.length; k++) {
      if (counts[k]) centres[k] = [sums[k]![0] / counts[k]!, sums[k]![1] / counts[k]!, sums[k]![2] / counts[k]!]
    }
  }

  // Keep colours biggest first, unless one is a speck, a near-duplicate of a
  // kept colour, or a blend between two kept ones.
  const order = centres.map((c, k) => ({ c, share: counts[k]! / samples.length })).sort((a, b) => b.share - a.share)
  const kept: Rgb[] = []
  for (const { c, share } of order) {
    if (!kept.length) {
      kept.push(c)
      continue
    }
    if (share < minShare) continue
    if (kept.some((k) => Math.sqrt(dist2(c, k)) < mergeDistance)) continue
    let blend = false
    for (let i = 0; i < kept.length && !blend; i++) {
      for (let j = i + 1; j < kept.length && !blend; j++) {
        if (distToSegment(c, kept[i]!, kept[j]!) < blendDistance) blend = true
      }
    }
    if (!blend) kept.push(c)
  }
  return kept.map((c) => [Math.round(c[0]), Math.round(c[1]), Math.round(c[2])] as Rgb)
}

/**
 * Flatten RGBA pixels in place: under the alpha cutoff → fully clear,
 * otherwise opaque in the nearest of the image's main colours.
 * Returns the colours used.
 */
export function flattenPixels(data: Uint8ClampedArray, options: FlattenOptions = {}): Rgb[] {
  const alphaCutoff = options.alphaCutoff ?? 128
  const palette = mainColors(data, alphaCutoff, options)
  for (let o = 0; o < data.length; o += 4) {
    if (!palette.length || data[o + 3]! < alphaCutoff) {
      data[o] = data[o + 1] = data[o + 2] = data[o + 3] = 0
      continue
    }
    const c = palette[nearest([data[o]!, data[o + 1]!, data[o + 2]!], palette)]!
    data[o] = c[0]
    data[o + 1] = c[1]
    data[o + 2] = c[2]
    data[o + 3] = 255
  }
  return palette
}
