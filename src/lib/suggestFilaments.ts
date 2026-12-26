/**
 * Suggest filaments: which of the user's spools (My filaments) print the
 * project's stickers closest to their images. A set is scored by how far
 * each image color is from the nearest color the set can mix to, with the
 * same palette and color matcher the print uses.
 */
import type { Filament } from '../types'
import {
  buildFilamentMixPalette,
  coverOver,
  hexToRgb,
  matchColorHex,
  matchDistancesLab,
  MIX_CANDIDATE_LIMIT,
  rgbToHex,
  rgbToOklab,
} from './color'
import { MIN_FILAMENTS, PRINT_ALPHA_MIN } from './limits'
import { materialFamily } from './materials'
import { findLoadedFilament, type MyFilament } from './myFilaments'
import { yieldToPage } from './yieldToPage'

/** One sticker's colors: its cells as RGBA, and the thickness they print at. */
export type SuggestTarget = { rgba: ArrayLike<number>; thicknessMm: number }

type Lab = ReturnType<typeof rgbToOklab>
export type ColorBins = { thicknessMm: number; labs: Lab[]; weights: number[] }[]

/** Sets to try all of, rather than search, when there are no more than this. */
const EXHAUSTIVE_LIMIT = 1500
/** A spool that improves the average difference by less than this isn't worth a slot. */
const MIN_GAIN = 0.25

/**
 * The stickers' colors over the object filament, as a weighted histogram per
 * thickness. Every sticker counts alike. Within one, a color's weight is the
 * square root of its share of the area, so a small accent (a logo's red dot)
 * still asks for its filament next to a large background.
 */
export function colorBins(targets: readonly SuggestTarget[], objectColor: string): ColorBins {
  const byThickness = new Map<number, { labs: Lab[]; weights: number[] }>()
  for (const { rgba, thicknessMm } of targets) {
    const hist = new Map<number, { r: number; g: number; b: number; n: number }>()
    for (let o = 0; o + 3 < rgba.length; o += 4) {
      const a = rgba[o + 3]!
      if (a < PRINT_ALPHA_MIN) continue
      let r = rgba[o]!
      let g = rgba[o + 1]!
      let b = rgba[o + 2]!
      if (a < 255) ({ r, g, b } = hexToRgb(coverOver(rgbToHex({ r, g, b }), objectColor, a)))
      const key = ((r >> 4) << 8) | ((g >> 4) << 4) | (b >> 4)
      const bin = hist.get(key)
      if (bin) {
        bin.r += r
        bin.g += g
        bin.b += b
        bin.n++
      } else hist.set(key, { r, g, b, n: 1 })
    }
    const bins = [...hist.values()]
    const total = bins.reduce((s, x) => s + Math.sqrt(x.n), 0)
    if (!total) continue
    let group = byThickness.get(thicknessMm)
    if (!group) byThickness.set(thicknessMm, (group = { labs: [], weights: [] }))
    for (const x of bins) {
      group.labs.push(rgbToOklab({ r: x.r / x.n, g: x.g / x.n, b: x.b / x.n }))
      group.weights.push(Math.sqrt(x.n) / total)
    }
  }
  return [...byThickness].map(([thicknessMm, g]) => ({ thicknessMm, ...g }))
}

/**
 * Average color difference (OKLab ×100, lower is closer) between the images
 * and the nearest color these filaments mix to. Only the coarse mixes count
 * (halves, quarters, thirds): finer ones need layers a sticker may not have.
 */
export function scoreFilaments(
  bins: ColorBins,
  filaments: Filament[],
  objectFilament: Filament | null,
): number {
  const n = filaments.length
  const coarse = n + (3 * n * (n - 1)) / 2 + (n * (n - 1) * (n - 2)) / 6
  let sum = 0
  let weight = 0
  for (const group of bins) {
    const palette = buildFilamentMixPalette(filaments, Math.min(coarse, MIX_CANDIDATE_LIMIT), {
      objectFilament,
      thicknessMm: group.thicknessMm,
    })
    const labs = palette.map((m) => rgbToOklab(hexToRgb(matchColorHex(m))))
    const out = new Float64Array(labs.length)
    group.labs.forEach((target, i) => {
      matchDistancesLab(target, labs, null, out)
      let best = Infinity
      for (const d of out) if (d < best) best = d
      sum += best * group.weights[i]!
      weight += group.weights[i]!
    })
  }
  return weight ? sum / weight : 0
}

/**
 * The spools worth choosing from: those loaded and those in My filaments,
 * each once, without the ones already kept and, when asked, only of the
 * object filament's base material (they print together). `loaded` is empty
 * while the starter filaments stand in: they may not be spools the user has.
 */
export function suggestCandidates(
  library: readonly MyFilament[],
  loaded: readonly Filament[],
  keep: readonly Filament[],
  material?: string | null,
): MyFilament[] {
  const family = material == null ? null : materialFamily(material || 'PLA')
  const spools = [...loaded, ...library.filter((m) => !findLoadedFilament(loaded, m))]
  return spools.filter(
    (m) =>
      !keep.some((f) => f.id === m.id) &&
      !findLoadedFilament(keep, m) &&
      (family == null || materialFamily(m.material || 'PLA') === family),
  )
}

function combinations(n: number, k: number): number {
  let out = 1
  for (let i = 1; i <= k; i++) out = (out * (n - k + i)) / i
  return out
}

function* choose(n: number, k: number, from = 0): Generator<number[]> {
  if (k === 0) {
    yield []
    return
  }
  for (let i = from; i <= n - k; i++) {
    for (const rest of choose(n, k - 1, i + 1)) yield [i, ...rest]
  }
}

/**
 * The best set of up to `count` filaments: `keep` (the object filament and
 * any a sticker is set to) plus spools from `candidates`. Small libraries are
 * searched completely; larger ones add the most helpful spool in turn, then
 * swap while a swap helps. Spools that add next to nothing are left out, so
 * the set can be smaller than `count`. Null if canceled.
 */
export async function suggestFilaments(options: {
  bins: ColorBins
  keep: Filament[]
  candidates: readonly MyFilament[]
  objectFilament: Filament | null
  count: number
  isCancelled?: () => boolean
}): Promise<{ picked: MyFilament[]; score: number } | null> {
  const { bins, keep, candidates, objectFilament, count, isCancelled } = options
  const score = (picked: number[]) =>
    scoreFilaments(bins, [...keep, ...picked.map((i) => candidates[i]!)], objectFilament)
  let pauseAt = Date.now() + 30
  const pause = async () => {
    if (Date.now() < pauseAt) return !isCancelled?.()
    await yieldToPage()
    pauseAt = Date.now() + 30
    return !isCancelled?.()
  }

  const k = Math.max(0, Math.min(candidates.length, count - keep.length))
  let picked: number[] = []
  let best = Infinity
  if (combinations(candidates.length, k) <= EXHAUSTIVE_LIMIT) {
    for (const set of choose(candidates.length, k)) {
      const s = score(set)
      if (s < best) {
        best = s
        picked = set
      }
      if (!(await pause())) return null
    }
  } else {
    while (picked.length < k) {
      let next = -1
      best = Infinity
      for (let c = 0; c < candidates.length; c++) {
        if (picked.includes(c)) continue
        const s = score([...picked, c])
        if (s < best) {
          best = s
          next = c
        }
        if (!(await pause())) return null
      }
      picked.push(next)
    }
    for (let sweep = 0; sweep < 3; sweep++) {
      let changed = false
      for (let slot = 0; slot < picked.length; slot++) {
        for (let c = 0; c < candidates.length; c++) {
          if (picked.includes(c)) continue
          const trial = picked.with(slot, c)
          const s = score(trial)
          if (s < best - 1e-9) {
            best = s
            picked = trial
            changed = true
          }
          if (!(await pause())) return null
        }
      }
      if (!changed) break
    }
  }

  // Free the slots that hardly help.
  if (!Number.isFinite(best)) best = score(picked)
  while (picked.length && keep.length + picked.length > MIN_FILAMENTS) {
    let drop = -1
    let dropScore = Infinity
    for (let slot = 0; slot < picked.length; slot++) {
      const s = score(picked.filter((_, i) => i !== slot))
      if (s < dropScore) {
        dropScore = s
        drop = slot
      }
      if (!(await pause())) return null
    }
    if (dropScore - best >= MIN_GAIN) break
    picked = picked.filter((_, i) => i !== drop)
    best = dropScore
  }
  return { picked: picked.map((i) => candidates[i]!), score: best }
}
