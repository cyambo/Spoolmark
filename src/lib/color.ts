import type { Filament, FilamentMix } from '../types'
import { materialFamily, type MaterialFamily } from './materials'
import { PRINT_ALPHA_MIN } from './limits'
import { printableByLayers, UNLIMITED_LAYERS } from './mixLayers'

export interface Rgb {
  r: number
  g: number
  b: number
}

/** What hexToRgb gives for text that isn't a hex color (the export's fallback gray, #CCCCCC). */
const BAD_HEX_RGB: Rgb = { r: 0xcc, g: 0xcc, b: 0xcc }

export function hexToRgb(hex: string): Rgb {
  const h = String(hex ?? '').replace('#', '').trim()
  // Anything else parsed to NaN channels, which turned into "#NANNANNAN"
  // and NaN distances that broke color matching.
  if (!/^[0-9a-fA-F]+$/.test(h)) return { ...BAD_HEX_RGB }
  const full =
    h.length === 3
      ? h
          .split('')
          .map((c) => c + c)
          .join('')
      : h.padStart(6, '0').slice(0, 6)
  return {
    r: parseInt(full.slice(0, 2), 16),
    g: parseInt(full.slice(2, 4), 16),
    b: parseInt(full.slice(4, 6), 16),
  }
}

export function rgbToHex({ r, g, b }: Rgb): string {
  const clamp = (n: number) => Math.max(0, Math.min(255, Math.round(n)))
  return (
    '#' +
    [clamp(r), clamp(g), clamp(b)]
      .map((n) => n.toString(16).padStart(2, '0'))
      .join('')
      .toUpperCase()
  )
}

/** sRGB 0–255 → CIE Lab (D65). Used for perceptual nearest-color matching. */
export function rgbToLab({ r, g, b }: Rgb): { L: number; a: number; b: number } {
  const R = srgbToLinear(r)
  const G = srgbToLinear(g)
  const B = srgbToLinear(b)
  // sRGB to XYZ (D65)
  let x = R * 0.4124564 + G * 0.3575761 + B * 0.1804375
  let y = R * 0.2126729 + G * 0.7151522 + B * 0.072175
  let z = R * 0.0193339 + G * 0.119192 + B * 0.9503041
  x /= 0.95047
  y /= 1
  z /= 1.08883
  const f = (t: number) => (t > 0.008856 ? Math.cbrt(t) : 7.787 * t + 16 / 116)
  const fx = f(x)
  const fy = f(y)
  const fz = f(z)
  return { L: 116 * fy - 16, a: 500 * (fx - fy), b: 200 * (fy - fz) }
}

/** CIE76 ΔE in Lab — more perceptual than weighted sRGB for posterize matching. */
export function colorDistance(a: Rgb, b: Rgb): number {
  const A = rgbToLab(a)
  const B = rgbToLab(b)
  const dL = A.L - B.L
  const da = A.a - B.a
  const db = A.b - B.b
  return Math.sqrt(dL * dL + da * da + db * db)
}

export type Lab = { L: number; a: number; b: number }

/**
 * sRGB → OKLab, scaled ×100 (L 0–100) so distances read on about the same
 * scale as CIE ΔE. OKLab is far more even than CIELAB: CIE76 overstates
 * differences between saturated colors (and bends blues towards purple), so
 * nearest-color matches in it pick muddy mixes over the clean ones.
 */
export function rgbToOklab({ r, g, b }: Rgb): Lab {
  const R = srgbToLinear(r)
  const G = srgbToLinear(g)
  const B = srgbToLinear(b)
  const l = Math.cbrt(0.4122214708 * R + 0.5363325363 * G + 0.0514459929 * B)
  const m = Math.cbrt(0.2119034982 * R + 0.6806995451 * G + 0.1073969566 * B)
  const s = Math.cbrt(0.0883024619 * R + 0.2817188376 * G + 0.6299787005 * B)
  return {
    L: 100 * (0.2104542553 * l + 0.793617785 * m - 0.0040720468 * s),
    a: 100 * (1.9779984951 * l - 2.428592205 * m + 0.4505937099 * s),
    b: 100 * (0.0259040371 * l + 0.7827717662 * m - 0.808675766 * s),
  }
}

/** OKLab (×100, as rgbToOklab gives it) → sRGB, channels rounded and clamped. */
export function oklabToRgb({ L, a, b }: Lab): Rgb {
  const l = (L + 0.3963377774 * a + 0.2158037573 * b) / 100
  const m = (L - 0.1055613458 * a - 0.0638541728 * b) / 100
  const s = (L - 0.0894841775 * a - 1.291485548 * b) / 100
  const l3 = l * l * l
  const m3 = m * m * m
  const s3 = s * s * s
  const ch = (v: number) => Math.round(linearToSrgb(v))
  return {
    r: ch(4.0767416621 * l3 - 3.3077115913 * m3 + 0.2309699292 * s3),
    g: ch(-1.2684380046 * l3 + 2.6097574011 * m3 - 0.3413193965 * s3),
    b: ch(-0.0041960863 * l3 - 0.7034186147 * m3 + 1.707614701 * s3),
  }
}

/**
 * Color difference used to match image colors to printable mixes: OKLab
 * distance (×100). colorDistance (CIE76) stays for code that compares
 * against ΔE thresholds.
 */
export function matchDistance(a: Rgb, b: Rgb): number {
  return Math.sqrt(labDistSq(rgbToOklab(a), rgbToOklab(b)))
}

function labDistSq(A: Lab, B: Lab): number {
  const dL = A.L - B.L
  const da = A.a - B.a
  const db = A.b - B.b
  return dL * dL + da * da + db * db
}

/*
 * Colors the filaments can't reach keep their hue. Plain nearest distance
 * gives up hue before lightness: with no dark blue to hand, a navy matched a
 * dark purple rather than the cyan that is loaded, and a whole wave printed
 * purple. So once even the best match is off by more than HUE_KEEP_GAP_START,
 * the match weighs hue error up and lightness error down, fully so from
 * HUE_KEEP_GAP_FULL. Only chromatic colors: hue means nothing near gray.
 * Colors within reach (the best match closer than HUE_KEEP_GAP_START) match
 * by plain OKLab distance, as before.
 */
/** Best-match distance (OKLab ×100) from which a color counts as out of reach. */
export const HUE_KEEP_GAP_START = 6
/** Best-match distance at which out-of-reach weighting is at full strength. */
export const HUE_KEEP_GAP_FULL = 10
/** OKLab chroma (×100) below which a color counts as neutral: no hue to keep. */
export const HUE_KEEP_CHROMA_START = 1.5
/** Chroma from which a color's hue counts in full. */
export const HUE_KEEP_CHROMA_FULL = 4
/** Lightness error weight at full strength (1 = plain distance). */
export const HUE_KEEP_LIGHTNESS_WEIGHT = 0.25
/** Hue error weight at full strength (1 = plain distance). */
export const HUE_KEEP_HUE_WEIGHT = 1.5

function ramp(x: number, from: number, to: number): number {
  return Math.max(0, Math.min(1, (x - from) / (to - from)))
}

/**
 * How strongly (0–1) matching a color keeps its hue, given its gap: the
 * plain distance to the best printable match. 0 = plain OKLab distance.
 */
export function hueKeepStrength(target: Lab, gap: number): number {
  const chroma = Math.hypot(target.a, target.b)
  return ramp(gap, HUE_KEEP_GAP_START, HUE_KEEP_GAP_FULL) *
    ramp(chroma, HUE_KEEP_CHROMA_START, HUE_KEEP_CHROMA_FULL)
}

/**
 * Squared OKLab distance with lightness and hue weighed by `strength`
 * (hueKeepStrength): at 0 exactly labDistSq. The usual ΔH shrinks with the
 * smaller chroma, so a dark, dull color (a deep navy) would hardly mind
 * which hue it got. At full strength the hue error is measured on the more
 * colorful of the two instead: a hue turned by some angle costs as much as
 * that turn looks on the brighter color.
 */
function hueKeepDistSq(T: Lab, P: Lab, strength: number): number {
  const dL = T.L - P.L
  const da = T.a - P.a
  const db = T.b - P.b
  if (strength <= 0) return dL * dL + da * da + db * db
  const ct = Math.hypot(T.a, T.b)
  const cp = Math.hypot(P.a, P.b)
  const dC = ct - cp
  const dH2 = Math.max(0, da * da + db * db - dC * dC)
  // 2·(1 − cos Δh)·C² is ΔH² at chroma C; dH2 is the same at √(ct·cp).
  const cmax = Math.max(ct, cp)
  // A neutral option has no hue to be wrong. OKLab's rounded matrix leaves
  // white and gray a few millionths of chroma, towards yellow: read as a hue,
  // it priced them as the opposite of every blue. Ramp in, as for targets.
  const hued = ramp(cp, HUE_KEEP_CHROMA_START, HUE_KEEP_CHROMA_FULL)
  const keptH2 = hued > 0 && ct > 1e-6 ? 2 * (1 - (T.a * P.a + T.b * P.b) / (ct * cp)) * cmax * cmax : dH2
  const hue2 = dH2 + (keptH2 - dH2) * strength * hued
  const wL = 1 - (1 - HUE_KEEP_LIGHTNESS_WEIGHT) * strength
  const wH = 1 + (HUE_KEEP_HUE_WEIGHT - 1) * strength
  return wL * wL * dL * dL + dC * dC + wH * wH * hue2
}

/**
 * Match distances from a color to each option (all in OKLab ×100), the one
 * color matcher every path shares: the mix choice, the resolved stack, the
 * Choose colors preview and posterized thumbnails. Plain OKLab distance
 * while some option is close; hue-keeping (see HUE_KEEP_GAP_START) when none
 * is. Options with `allowed[i]` false are left out (Infinity) and don't
 * count towards the gap.
 */
export function matchDistancesLab(
  target: Lab,
  options: Lab[],
  allowed?: ArrayLike<boolean> | null,
  out: Float64Array = new Float64Array(options.length),
): Float64Array {
  let gapSq = Infinity
  for (let i = 0; i < options.length; i++) {
    if (allowed && !allowed[i]) {
      out[i] = Infinity
      continue
    }
    const d = labDistSq(target, options[i]!)
    out[i] = d
    if (d < gapSq) gapSq = d
  }
  const strength = Number.isFinite(gapSq) ? hueKeepStrength(target, Math.sqrt(gapSq)) : 0
  for (let i = 0; i < options.length; i++) {
    if (!Number.isFinite(out[i]!)) continue
    out[i] = Math.sqrt(strength > 0 ? hueKeepDistSq(target, options[i]!, strength) : out[i]!)
  }
  return out
}

/**
 * Best match for a color among options already in OKLab (matchDistancesLab),
 * skipping options with `allowed[i]` false. 0 if none is allowed.
 */
export function nearestLabIndex(
  target: Lab,
  paletteLab: Lab[],
  allowed?: ArrayLike<boolean> | null,
): number {
  const d = matchDistancesLab(target, paletteLab, allowed)
  let best = 0
  let bestDist = Infinity
  for (let i = 0; i < d.length; i++) {
    if (d[i]! < bestDist) {
      bestDist = d[i]!
      best = i
    }
  }
  return best
}

export async function loadImage(dataUrl: string): Promise<HTMLImageElement> {
  return new Promise((resolve, reject) => {
    const img = new Image()
    img.onload = () => resolve(img)
    img.onerror = () => reject(new Error('Failed to load sticker image'))
    img.src = dataUrl
  })
}

function srgbToLinearExact(c: number): number {
  const x = c / 255
  return x <= 0.04045 ? x / 12.92 : Math.pow((x + 0.055) / 1.055, 2.4)
}

/** srgbToLinear for whole channel values: posterizing calls it per pixel. */
const SRGB_TO_LINEAR = Float64Array.from({ length: 256 }, (_, c) => srgbToLinearExact(c))

/** sRGB channel 0–255 → linear light 0–1. */
export function srgbToLinear(c: number): number {
  return (c | 0) === c && c >= 0 && c <= 255 ? SRGB_TO_LINEAR[c]! : srgbToLinearExact(c)
}

/** Linear light 0–1 → sRGB channel 0–255. */
export function linearToSrgb(v: number): number {
  const x = Math.max(0, Math.min(1, v))
  const s = x <= 0.0031308 ? x * 12.92 : 1.055 * Math.pow(x, 1 / 2.4) - 0.055
  return s * 255
}

/**
 * Weighted mix of colors in linear light. Averaging gamma-encoded sRGB makes
 * blends too dark (50/50 red + green → #808000 instead of #BCBC00); light from
 * interleaved layers adds linearly.
 */
function mixRgb(components: { rgb: Rgb; ratio: number }[]): Rgb {
  let r = 0
  let g = 0
  let b = 0
  let sum = 0
  for (const c of components) {
    r += srgbToLinear(c.rgb.r) * c.ratio
    g += srgbToLinear(c.rgb.g) * c.ratio
    b += srgbToLinear(c.rgb.b) * c.ratio
    sum += c.ratio
  }
  if (sum <= 0) return { r: 0, g: 0, b: 0 }
  return { r: linearToSrgb(r / sum), g: linearToSrgb(g / sum), b: linearToSrgb(b / sum) }
}

/** Interpolate a → b in linear light (t = 0 → a, t = 1 → b). */
function lerpRgb(a: Rgb, b: Rgb, t: number): Rgb {
  const u = Math.max(0, Math.min(1, t))
  const ch = (x: number, y: number) =>
    linearToSrgb(srgbToLinear(x) * (1 - u) + srgbToLinear(y) * u)
  return { r: ch(a.r, b.r), g: ch(a.g, b.g), b: ch(a.b, b.b) }
}

function normalizeRatios(ratios: number[]): number[] {
  const sum = ratios.reduce((a, b) => a + b, 0)
  if (sum <= 0) return ratios.map(() => 0)
  const out = ratios.map((r) => Math.round((r / sum) * 10000) / 10000)
  const drift = 1 - out.reduce((a, b) => a + b, 0)
  out[out.length - 1] = Math.round((out[out.length - 1] + drift) * 10000) / 10000
  return out
}

/** CIE L* where the TD estimate's lightness curve has a point. */
const TD_ESTIMATE_L = [20, 35, 50, 65, 80, 90, 100]
/** ln(TD mm) of a neutral gray at each of those L*. */
const TD_ESTIMATE_LOG_TD = [-1.5408, -0.4432, -0.2678, -0.1353, 0.4049, 1.091, 0.6453]
/** Added to ln(TD) per 100 of chroma (C*), which counts up to TD_ESTIMATE_CHROMA_CAP. */
const TD_ESTIMATE_LOG_PER_CHROMA = 3.433
const TD_ESTIMATE_CHROMA_CAP = 40
/**
 * Added to ln(TD) by material: PETG reads about 1.4× as translucent as PLA of
 * the same color, ABS about 0.77×. Other materials had too few library
 * readings to tell apart from PLA (TPU's factor made cross-validation worse).
 */
const TD_ESTIMATE_LOG_MATERIAL: Partial<Record<MaterialFamily, number>> = {
  PETG: 0.3549,
  ABS: -0.2668,
}

/**
 * Estimate TD (mm) from color and material, for filaments without a TD-1
 * reading. `material` is the filament's material as typed or listed ("PLA",
 * "Silk PLA", "PETG-CF"…); missing means PLA.
 *
 * Fitted (median regression on ln TD, smoothed) to the 692 FilamentColors.xyz
 * swatches with a TD in public/data. Darker colors are more opaque, whites a
 * little less translucent than light tints, and grays far more opaque than
 * vivid colors of the same lightness (chroma raises TD up to C* 40).
 * Cross-validated, half of estimates are within 2× of the real TD and the
 * median error is about 1.3 mm: color can't see silk, metallic or
 * translucent filaments. Prefer a real TD-1 reading when available.
 */
export function estimateTd(colorHex: string, material?: string): number {
  const { L, a, b } = rgbToLab(hexToRgb(colorHex))
  const knots = TD_ESTIMATE_L
  const l = Math.max(knots[0], Math.min(knots[knots.length - 1], Number.isFinite(L) ? L : 50))
  let k = 0
  while (k < knots.length - 2 && l > knots[k + 1]) k++
  const t = (l - knots[k]) / (knots[k + 1] - knots[k])
  const logTd = TD_ESTIMATE_LOG_TD[k] * (1 - t) + TD_ESTIMATE_LOG_TD[k + 1] * t
  const chroma = Math.min(Math.hypot(a, b), TD_ESTIMATE_CHROMA_CAP)
  const byMaterial = (material && TD_ESTIMATE_LOG_MATERIAL[materialFamily(material)]) || 0
  const td = Math.exp(logTd + (TD_ESTIMATE_LOG_PER_CHROMA * chroma) / 100 + byMaterial)
  return Math.max(0.15, Math.min(12, Number.isFinite(td) ? td : 1))
}

export function filamentTd(filament: Filament): number {
  return filament.td != null && Number.isFinite(filament.td) && filament.td > 0
    ? filament.td
    : estimateTd(filament.color, filament.material)
}

/**
 * TD (HueForge / TD-1S) is measured backlit, with light passing through the
 * filament once. Viewed front-lit, light crosses the layer twice and reads
 * against reflection, so the thickness that hides the base is roughly TD / 10.
 * Tune this if test prints show more or less show-through than the preview.
 */
export const TD_TO_HIDING_DISTANCE = 0.1

/** Front-lit hiding distance (mm) for a TD in mm: 10% of the base shows at this thickness. */
export function hidingDistanceMm(tdMm: number): number {
  return Math.max(0.001, tdMm * TD_TO_HIDING_DISTANCE)
}

/**
 * Fraction of the base color that shows through `thicknessMm` of a filament
 * with transmission distance `tdMm`, viewed front-lit.
 * Beer-Lambert in base 10 over the hiding distance: T = 10^(−t / (TD × 0.1)).
 */
export function transmissionThrough(tdMm: number, thicknessMm: number): number {
  const hd = hidingDistanceMm(Math.max(0.01, tdMm))
  const t = Math.max(0, thicknessMm)
  return Math.pow(10, -t / hd)
}

/**
 * Apparent RGB of a top color sitting over a base, given top-layer TD + thickness.
 * transmit→1 means the base shows through fully; 0 means fully opaque top.
 */
export function apparentOverBase(
  topHex: string,
  baseHex: string,
  topTdMm: number,
  thicknessMm: number,
): string {
  const transmit = transmissionThrough(topTdMm, thicknessMm)
  return rgbToHex(lerpRgb(hexToRgb(topHex), hexToRgb(baseHex), transmit))
}

/**
 * Apparent color of a top layer with coverage alpha (0–255) over a base.
 * alpha=255 → same as apparentOverBase; alpha=0 → pure base.
 * Model: coverage * lerp(top, base, transmit) + (1 − coverage) * base.
 */
export function apparentOverBaseWithAlpha(
  topHex: string,
  baseHex: string,
  topTdMm: number,
  thicknessMm: number,
  alpha: number,
): string {
  const coverage = Math.max(0, Math.min(1, alpha / 255))
  if (coverage <= 0) return baseHex
  const over = apparentOverBase(topHex, baseHex, topTdMm, thicknessMm)
  if (coverage >= 1) return over
  return rgbToHex(lerpRgb(hexToRgb(baseHex), hexToRgb(over), coverage))
}

/** An opaque color laid over a base with coverage alpha (0–255), in linear light. */
export function coverOver(topHex: string, baseHex: string, alpha: number): string {
  return rgbToHex(lerpRgb(hexToRgb(baseHex), hexToRgb(topHex), Math.max(0, Math.min(1, alpha / 255))))
}

/** Harmonic-mean TD for a mix (optical depths add). */
export function mixEffectiveTd(
  components: { filamentIndex: number; ratio: number }[],
  filaments: Filament[],
): number {
  let optical = 0
  for (const c of components) {
    const f = filaments[c.filamentIndex]
    if (!f) continue
    optical += c.ratio / filamentTd(f)
  }
  if (optical <= 0) return 1
  return 1 / optical
}

export function matchColorHex(mix: FilamentMix): string {
  return mix.apparentColor || mix.color
}

/**
 * Candidate pool size for choosing a sticker's mixes. Larger than the 32 slots
 * a sticker can use: the image decides which of these are worth a slot.
 */
export const MIX_CANDIDATE_LIMIT = 512

/**
 * Build printable colors from physical filaments: pures first, then 2-way and
 * 3-way mixes (coarse ratios first), capped at `maxColors`.
 *
 * When `objectFilament` is set, `apparentColor` is the recipe color as it would
 * look printed over that object filament at `thicknessMm` (TD-aware).
 */
export function buildFilamentMixPalette(
  filaments: Filament[],
  maxColors = 32,
  options?: {
    objectFilament?: Filament | null
    thicknessMm?: number
  },
): FilamentMix[] {
  if (filaments.length === 0) return []

  const objectFilament = options?.objectFilament ?? null
  const thicknessMm = options?.thicknessMm ?? 0.4
  const baseHex = objectFilament?.color ?? null

  const rgbs = filaments.map((f) => hexToRgb(f.color))
  const out: FilamentMix[] = []
  const seen = new Set<string>()

  const push = (components: { filamentIndex: number; ratio: number }[]) => {
    if (out.length >= maxColors) return
    const ratios = normalizeRatios(components.map((x) => x.ratio))
    const normalized = components.map((c, i) => ({ ...c, ratio: ratios[i] }))
    const key = normalized
      .map((c) => `${c.filamentIndex}:${c.ratio.toFixed(4)}`)
      .sort()
      .join('|')
    if (seen.has(key)) return
    seen.add(key)
    const color = rgbToHex(
      mixRgb(normalized.map((c) => ({ rgb: rgbs[c.filamentIndex], ratio: c.ratio }))),
    )

    let apparentColor = color
    if (baseHex) {
      // Pure object filament on itself → solid object color
      if (
        normalized.length === 1 &&
        objectFilament &&
        filaments[normalized[0].filamentIndex]?.id === objectFilament.id
      ) {
        apparentColor = objectFilament.color
      } else {
        const td = mixEffectiveTd(normalized, filaments)
        apparentColor = apparentOverBase(color, baseHex, td, thicknessMm)
      }
    }

    out.push({
      id: key,
      color,
      apparentColor,
      components: normalized,
      isPure: normalized.length === 1,
    })
  }

  for (let i = 0; i < filaments.length; i++) {
    push([{ filamentIndex: i, ratio: 1 }])
  }

  // Coarse blends first, for every pair (and both directions) before finer
  // ones, so the cap never keeps only the "mostly i" side of each pair. Fine
  // ratios come last: they need many layers, which a thin shell doesn't have.
  const pair = (a: number, b: number) => {
    for (let i = 0; i < filaments.length; i++) {
      for (let j = i + 1; j < filaments.length; j++) {
        push([
          { filamentIndex: i, ratio: a },
          { filamentIndex: j, ratio: b },
        ])
      }
    }
  }
  const triple = (ra: number, rb: number, rc: number) => {
    for (let i = 0; i < filaments.length; i++) {
      for (let j = i + 1; j < filaments.length; j++) {
        for (let k = j + 1; k < filaments.length; k++) {
          push([
            { filamentIndex: i, ratio: ra },
            { filamentIndex: j, ratio: rb },
            { filamentIndex: k, ratio: rc },
          ])
        }
      }
    }
  }

  pair(0.5, 0.5)
  pair(0.75, 0.25)
  pair(0.25, 0.75)
  triple(1 / 3, 1 / 3, 1 / 3)
  pair(0.625, 0.375)
  pair(0.375, 0.625)
  triple(0.5, 0.25, 0.25)
  triple(0.25, 0.5, 0.25)
  triple(0.25, 0.25, 0.5)
  pair(0.875, 0.125)
  pair(0.125, 0.875)

  return out
}

/**
 * Choose `maxColors` mixes from the palette for an image: every pure filament
 * (they're physical slots anyway), then greedily the mix that most lowers the
 * image's total color error (ΔE to its nearest chosen color, matched on
 * apparent colors). Picking by "most frequent nearest match" instead wasted
 * slots on near-duplicates of colors already covered.
 */
export async function selectMixesForImage(
  imageDataUrl: string,
  palette: FilamentMix[],
  maxColors: number,
  sampleSize = 64,
): Promise<FilamentMix[]> {
  if (palette.length === 0) return []
  const n = Math.max(1, Math.min(maxColors, palette.length))
  if (n >= palette.length) return palette

  const pureIdx = palette.flatMap((m, i) => (m.isPure ? [i] : []))
  if (n <= pureIdx.length) return pureIdx.slice(0, n).map((i) => palette[i])

  const data = await sampleImagePixels(imageDataUrl, sampleSize)
  if (!data) return palette.slice(0, n)
  const picked = selectMixIndicesForPixels(data, palette, n)
  return picked.map((i) => palette[i])
}

/**
 * selectMixesForImage over pixels already in hand (a sticker's smoothed
 * cells): the same shortcuts, then the same greedy choice.
 */
export function selectMixesForPixels(
  rgba: ArrayLike<number>,
  palette: FilamentMix[],
  maxColors: number,
  /** Per pixel: blend layers the shell has there (see blendLayersAt). Omit = no limit. */
  layers?: ArrayLike<number>,
): FilamentMix[] {
  if (palette.length === 0) return []
  const n = Math.max(1, Math.min(maxColors, palette.length))
  if (n >= palette.length) return palette
  const pureIdx = palette.flatMap((m, i) => (m.isPure ? [i] : []))
  if (n <= pureIdx.length) return pureIdx.slice(0, n).map((i) => palette[i])
  return selectMixIndicesForPixels(rgba, palette, n, layers).map((i) => palette[i])
}

/** Small RGBA samples of sticker images, least recently used first (16 KB each). */
const sampleCache = new Map<string, Promise<Uint8ClampedArray | null>>()
const SAMPLE_CACHE_SIZE = 32

/**
 * The image squeezed to size × size RGBA pixels. Cached: decoding a large
 * data URL costs far more than the mix choice that reads the sample.
 */
function sampleImagePixels(imageDataUrl: string, size: number): Promise<Uint8ClampedArray | null> {
  const key = `${size}:${imageDataUrl}`
  let pending = sampleCache.get(key)
  if (pending) {
    sampleCache.delete(key)
    sampleCache.set(key, pending)
    return pending
  }
  pending = (async () => {
    const img = await loadImage(imageDataUrl)
    const canvas = document.createElement('canvas')
    canvas.width = size
    canvas.height = size
    const ctx = canvas.getContext('2d', { willReadFrequently: true })
    if (!ctx) return null
    ctx.drawImage(img, 0, 0, size, size)
    return ctx.getImageData(0, 0, size, size).data
  })()
  const entry = pending
  entry.catch(() => {
    if (sampleCache.get(key) === entry) sampleCache.delete(key)
  })
  sampleCache.set(key, entry)
  while (sampleCache.size > SAMPLE_CACHE_SIZE) sampleCache.delete(sampleCache.keys().next().value!)
  return entry
}

/** Distance standing for "can't print here": far beyond any real color gap. */
const UNPRINTABLE_DIST = 1e6

/**
 * Greedy mix choice for RGBA pixels (pure, testable core of
 * selectMixesForImage). Returns palette indices in palette order.
 */
export function selectMixIndicesForPixels(
  rgba: ArrayLike<number>,
  palette: FilamentMix[],
  n: number,
  /**
   * Per pixel: blend layers the shell has there (see blendLayersAt). A mix
   * only counts for pixels that have the layers to print it. Omit = no limit.
   */
  layers?: ArrayLike<number>,
): number[] {
  const selected = new Set<number>()
  palette.forEach((m, i) => {
    if (m.isPure && selected.size < n) selected.add(i)
  })
  if (selected.size >= n || selected.size >= palette.length) return [...selected].sort((a, b) => a - b)

  // Histogram of opaque pixels on a 5-bit grid (and layer count) keeps the work small.
  const hist = new Map<number, { rgb: Rgb; layers: number; count: number }>()
  for (let o = 0; o + 3 < rgba.length; o += 4) {
    if (rgba[o + 3] < 24) continue
    const L = layers
      ? Math.max(1, Math.min(UNLIMITED_LAYERS, Math.round(layers[o / 4] ?? UNLIMITED_LAYERS)))
      : UNLIMITED_LAYERS
    const key = (((rgba[o] >> 3) << 10) | ((rgba[o + 1] >> 3) << 5) | (rgba[o + 2] >> 3)) * 16 + L
    const h = hist.get(key)
    if (h) h.count++
    else hist.set(key, { rgb: { r: rgba[o], g: rgba[o + 1], b: rgba[o + 2] }, layers: L, count: 1 })
  }
  const bins = [...hist.values()]
  const binLab = bins.map((b) => rgbToOklab(b.rgb))
  const palLab = palette.map((m) => rgbToOklab(hexToRgb(matchColorHex(m))))
  const printable = layers ? printableByLayers(palette) : null

  // Every greedy round reads the same bin → palette distances: work them out
  // once. A mix the bin's layers can't print is out of reach there.
  // Matched as cells will be (matchDistancesLab), so a color out of reach
  // makes the mixes that keep its hue worth a slot.
  const P = palette.length
  const table = new Float64Array(bins.length * P)
  for (let bi = 0; bi < bins.length; bi++) {
    const ok = printable?.[bins[bi].layers] ?? null
    const row = table.subarray(bi * P, (bi + 1) * P)
    matchDistancesLab(binLab[bi]!, palLab, ok, row)
    for (let pi = 0; pi < P; pi++) if (!Number.isFinite(row[pi]!)) row[pi] = UNPRINTABLE_DIST
  }
  const dist = (bi: number, pi: number) => table[bi * P + pi]!
  const best = bins.map((_, bi) => {
    let d = Infinity
    for (const pi of selected) d = Math.min(d, dist(bi, pi))
    return d
  })

  while (selected.size < n) {
    let bestGain = 0
    let bestIdx = -1
    for (let pi = 0; pi < palette.length; pi++) {
      if (selected.has(pi)) continue
      let gain = 0
      for (let bi = 0; bi < bins.length; bi++) {
        const d = dist(bi, pi)
        if (d < best[bi]) gain += (best[bi] - d) * bins[bi].count
      }
      if (gain > bestGain) {
        bestGain = gain
        bestIdx = pi
      }
    }
    // Nothing left improves the match: don't spend slots on unused mixes.
    if (bestIdx < 0) break
    selected.add(bestIdx)
    for (let bi = 0; bi < bins.length; bi++) best[bi] = Math.min(best[bi], dist(bi, bestIdx))
  }

  const pure = palette.map((m) => m.isPure)
  const counts = bins.map((b) => b.count)
  refineBySwaps(selected, pure, counts, dist, P)
  guardAccents(selected, pure, counts, binLab, dist, P)
  return [...selected].sort((a, b) => a - b)
}

/** Each bin's nearest and second-nearest chosen mix. */
function nearestTwo(
  selected: Set<number>,
  binCount: number,
  dist: (bi: number, pi: number) => number,
) {
  const near = new Int32Array(binCount)
  const d1 = new Float64Array(binCount)
  const d2 = new Float64Array(binCount)
  // An array, not the Set: iterating a Set per bin was most of the time.
  const chosen = [...selected]
  for (let bi = 0; bi < binCount; bi++) {
    let a = Infinity
    let b = Infinity
    let ai = -1
    for (const pi of chosen) {
      const d = dist(bi, pi)
      if (d < a) {
        b = a
        a = d
        ai = pi
      } else if (d < b) b = d
    }
    near[bi] = ai
    d1[bi] = a
    d2[bi] = b
  }
  return { near, d1, d2 }
}

/** Unused mixes each swap sweep tries: the ones that would help most if added. */
const SWAP_CANDIDATES = 32

/**
 * Swap pass after the greedy choice: for each chosen mix (pures stay, they
 * are physical slots), try unused mixes in its place and keep the swap that
 * lowers the image's total error most. The greedy order fixes early picks
 * that later ones made redundant; two sweeps catch most of it. Each sweep
 * tries the SWAP_CANDIDATES unused mixes that would lower the error most if
 * added, not all of them: the rest can't beat those once one is removed
 * (more than rarely), and trying every one made large palettes slow.
 */
function refineBySwaps(
  selected: Set<number>,
  pure: boolean[],
  counts: number[],
  dist: (bi: number, pi: number) => number,
  P: number,
) {
  const B = counts.length
  for (let sweep = 0; sweep < 2; sweep++) {
    let changed = false
    const { d1: now } = nearestTwo(selected, B, dist)
    const gains: { c: number; gain: number }[] = []
    for (let c = 0; c < P; c++) {
      if (selected.has(c)) continue
      let gain = 0
      for (let bi = 0; bi < B; bi++) {
        const d = dist(bi, c)
        if (d < now[bi]!) gain += (now[bi]! - d) * counts[bi]!
      }
      gains.push({ c, gain })
    }
    gains.sort((a, b) => b.gain - a.gain)
    const candidates = gains.slice(0, SWAP_CANDIDATES).map((g) => g.c)
    for (const s of [...selected]) {
      if (pure[s]) continue
      const { near, d1, d2 } = nearestTwo(selected, B, dist)
      // Error of each bin once s is gone.
      const without = new Float64Array(B)
      for (let bi = 0; bi < B; bi++) without[bi] = near[bi] === s ? d2[bi]! : d1[bi]!
      let bestDelta = -1e-9
      let bestC = -1
      for (const c of candidates) {
        if (selected.has(c)) continue
        let delta = 0
        for (let bi = 0; bi < B; bi++) {
          const nd = Math.min(without[bi]!, dist(bi, c))
          delta += (nd - d1[bi]!) * counts[bi]!
        }
        if (delta < bestDelta) {
          bestDelta = delta
          bestC = c
        }
      }
      if (bestC >= 0) {
        selected.delete(s)
        selected.add(bestC)
        changed = true
      }
    }
    if (!changed) break
  }
}

/** Least share of the image (by area) a color needs to be sure of a slot. */
export const ACCENT_SHARE = 0.003
/** How far (OKLab ×100) an accent may be from its nearest chosen mix before it gets its own. */
export const ACCENT_ERROR = 5
/** Colors this close (OKLab ×100) to a candidate accent count as around it. */
export const ACCENT_NEIGHBOURHOOD = 4

/**
 * Accent colors: total error weights colors by area, so a small but
 * distinct color (a thin outline, a logo's dot of color) can lose its slot
 * to finer steps in a large area. Any color bin with at least ACCENT_SHARE
 * of the image that is still more than ACCENT_ERROR from every chosen mix
 * gets the mix nearest it, in place of the chosen mix whose loss costs
 * least. Only colors that stand out count: a bin whose near colors
 * (within ACCENT_NEIGHBOURHOOD) hold fewer pixels than it does. A solid
 * accent is such a peak; a step of a gradient, or the in-between colors of
 * soft edges, have as much color all round them and don't qualify.
 */
function guardAccents(
  selected: Set<number>,
  pure: boolean[],
  counts: number[],
  binLab: Lab[],
  dist: (bi: number, pi: number) => number,
  P: number,
) {
  const B = counts.length
  const total = counts.reduce((a, b) => a + b, 0)
  if (!total) return
  const guarded = new Set<number>()
  const order = counts
    .map((c, bi) => ({ c, bi }))
    .filter((x) => x.c / total >= ACCENT_SHARE)
    .filter(({ c, bi }) => {
      let around = 0
      for (let bj = 0; bj < B; bj++) {
        if (bj !== bi && labDistSq(binLab[bi]!, binLab[bj]!) < ACCENT_NEIGHBOURHOOD ** 2) around += counts[bj]!
      }
      return around < c
    })
    .sort((a, b) => b.c - a.c)
  for (const { bi } of order) {
    const { near, d1, d2 } = nearestTwo(selected, B, dist)
    if (d1[bi]! <= ACCENT_ERROR) continue
    let c = -1
    let cd = Infinity
    for (let pi = 0; pi < P; pi++) {
      const d = dist(bi, pi)
      if (d < cd) {
        cd = d
        c = pi
      }
    }
    // Only worth a slot if a mix really is much closer.
    if (c < 0 || selected.has(c) || cd > d1[bi]! * 0.6) continue
    let drop = -1
    let dropCost = Infinity
    for (const s of selected) {
      if (pure[s] || guarded.has(s)) continue
      let cost = 0
      for (let bj = 0; bj < B; bj++) {
        if (near[bj] !== s) continue
        cost += (Math.min(d2[bj]!, dist(bj, c)) - d1[bj]!) * counts[bj]!
      }
      if (cost < dropCost) {
        dropCost = cost
        drop = s
      }
    }
    if (drop < 0) continue
    selected.delete(drop)
    selected.add(c)
    guarded.add(c)
  }
}

/** Posterize an image onto a mix palette; returns a PNG data URL (apparent colors). */
export async function posterizeImageToMixes(
  imageDataUrl: string,
  mixes: FilamentMix[],
): Promise<string> {
  const img = await loadImage(imageDataUrl)
  const w = img.naturalWidth || img.width
  const h = img.naturalHeight || img.height
  const canvas = document.createElement('canvas')
  canvas.width = w
  canvas.height = h
  const ctx = canvas.getContext('2d', { willReadFrequently: true })
  if (!ctx) throw new Error('Canvas unavailable')
  ctx.drawImage(img, 0, 0)
  const imageData = ctx.getImageData(0, 0, w, h)
  const { data } = imageData
  const palette = mixes.map((m) => hexToRgb(matchColorHex(m)))
  const paletteLab = palette.map(rgbToOklab)
  // Images repeat colors a lot: match each distinct color once.
  const nearest = new Map<number, number>()

  for (let i = 0; i < data.length; i += 4) {
    if (data[i + 3] < PRINT_ALPHA_MIN) continue
    const key = (data[i] << 16) | (data[i + 1] << 8) | data[i + 2]
    let idx = nearest.get(key)
    if (idx == null) {
      idx = nearestLabIndex(rgbToOklab({ r: data[i], g: data[i + 1], b: data[i + 2] }), paletteLab)
      nearest.set(key, idx)
    }
    const c = palette[idx]
    data[i] = c.r
    data[i + 1] = c.g
    data[i + 2] = c.b
  }

  ctx.putImageData(imageData, 0, 0)
  return canvas.toDataURL('image/png')
}
