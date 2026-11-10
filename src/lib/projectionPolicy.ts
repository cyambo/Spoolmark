/**
 * Shared surface-band policy for sticker projection.
 *
 * Preview (Decal or field patch) and export shells all reason about the same
 * "near surface under the sticker plane" concept. Keep the magic numbers here
 * so depth fences, facing gates, and right-angle drip rejection stay in sync.
 */

/** How far past measured surface depth a hit/triangle may still be accepted. */
export function surfaceDepthLimit(maxSurfaceDepth: number): number {
  return maxSurfaceDepth * 1.15 + 0.75
}

/** Allow ridges that poke above the sticker plane (negative depth). */
export function ridgeAllowance(maxSurfaceDepth: number): number {
  return Math.max(2.5, maxSurfaceDepth * 0.35 + 0.75)
}

/**
 * Depth band near the sticker plane where orthogonal walls are treated as
 * right-angle drip (tray rims, cabin corners), not groove walls.
 */
export function nearPlaneLimit(maxSurfaceDepth: number): number {
  return Math.max(1.35, maxSurfaceDepth * 0.4)
}

/** Minimum facing (n·projectorZ) inside the near-plane band. */
export function cornerFacingMin(wrapDeg: number): number {
  const wrapDot = Math.cos((wrapDeg * Math.PI) / 180)
  return Math.max(wrapDot, Math.cos((50 * Math.PI) / 180))
}

/** Looser facing floor for confirmed groove-wall hits under overhangs. */
export function steepFacingFloor(wrapDeg: number): number {
  const wrapDot = Math.cos((wrapDeg * Math.PI) / 180)
  return Math.min(wrapDot, Math.cos((160 * Math.PI) / 180))
}

/**
 * Pick the near-surface depth band from a sorted list of probe depths.
 *
 * Grooves: depths rise smoothly → keep the upper fence.
 * Hollow shells / windows: depths are bimodal (near wall + far interior) →
 * cut at the largest gap after the median so far walls never inflate the band.
 */
export function selectSurfaceBandDepth(sortedDepths: number[]): {
  maxSurface: number
  p50: number
  p90: number
  p95: number
  bimodal: boolean
  /** When bimodal, depth of the first far-cluster sample (punch-through). */
  punchThroughAt?: number
} {
  const n = sortedDepths.length
  const p50 = sortedDepths[Math.floor(n * 0.5)]
  const p90 = sortedDepths[Math.floor(n * 0.9)]
  const p95 = sortedDepths[Math.min(n - 1, Math.floor(n * 0.95))]

  // Largest gap in the upper half → bimodal cut (near cluster vs far wall).
  // Require both clusters to be meaningful so continuous curved hulls (Benchy
  // flanks) are not mistaken for hollow punch-through.
  let gapCut = sortedDepths[n - 1]
  let bestGap = 0
  let bestIdx = -1
  const gapStart = Math.max(1, Math.floor(n * 0.35))
  for (let i = gapStart; i < n - 1; i++) {
    const gap = sortedDepths[i + 1] - sortedDepths[i]
    if (gap > bestGap) {
      bestGap = gap
      gapCut = sortedDepths[i]
      bestIdx = i
    }
  }
  const nearFrac = bestIdx >= 0 ? (bestIdx + 1) / n : 1
  const farFrac = bestIdx >= 0 ? (n - bestIdx - 1) / n : 0
  // When most rays punch through openings (Benchy windows), the median can sit
  // in the FAR cluster. Key off a shallow near-cluster cut instead of p50.
  // Allow near-cluster tops up to ~10 — brain undersides often sit at 6–8 with
  // a long punch-through tail past 20.
  const bimodal =
    bestGap > 5.5 &&
    gapCut < p95 - 3 &&
    nearFrac >= 0.2 &&
    farFrac >= 0.12 &&
    gapCut <= Math.max(10, sortedDepths[Math.floor(n * 0.2)] + 4)
  const punchThroughAt =
    bimodal && bestIdx >= 0 && bestIdx + 1 < n
      ? sortedDepths[bestIdx + 1]
      : undefined

  // Soft fence around the common groove band (ignores punch-through outliers).
  const fence = p50 + Math.max(p90 - p50, 1.5) * 2.0
  let maxSurface = p50
  const hardCap = bimodal ? gapCut : fence
  for (const d of sortedDepths) {
    if (d <= hardCap) maxSurface = Math.max(maxSurface, d)
  }

  if (!bimodal) {
    maxSurface = Math.max(
      maxSurface,
      Math.min(p95 * 0.85, p50 + Math.max(p90 - p50, 1) * 2.2),
    )
  }

  // Mostly-flat faces next to right-angle walls (trays / hollow cuts).
  // Require the UPPER mid pack to stay flat too — brain ridges give a tiny p50
  // with a continuous sulcus climb in p75+, and must NOT take this clamp
  // (that starved groove depth and looked like peak-only shreds).
  if (p50 < 1.6 && p90 - p50 > 4) {
    const p75 = sortedDepths[Math.floor(n * 0.75)]
    if (p75 < 2.5) {
      maxSurface = Math.min(maxSurface, Math.max(p50 + 1.25, p90 * 0.55, 1.0))
    }
  }
  // Hollow shells: shallow near surface + deep interior cluster.
  if (p50 < 4 && p95 - p50 > 8) {
    maxSurface = Math.min(maxSurface, p50 + Math.max(3, (p90 - p50) * 1.6))
  }
  // Long punch-through tail: p90 is far above the median without a clean gap.
  // Prefer p75 as the local-surface anchor when the mid pack already climbs
  // (brain ridges → sulci). Using p50 alone starves grooves because ridge hits
  // dominate the median. Huge footprints still get a hard spanCap in measure.
  if (p90 - p50 > 10) {
    const p75 = sortedDepths[Math.floor(n * 0.75)]
    const base = p75 > p50 + 2 ? p75 : p50
    maxSurface = Math.min(maxSurface, base + 6)
  }
  // After a bimodal cut, never climb back toward the far cluster.
  if (bimodal) {
    maxSurface = Math.min(maxSurface, gapCut + 0.35)
  }

  return { maxSurface, p50, p90, p95, bimodal, punchThroughAt }
}
