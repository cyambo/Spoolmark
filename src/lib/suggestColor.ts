/**
 * A filament to add for each image color the loaded ones can't get close to
 * (see farColors): one of the user's own spools if one would do, else one from
 * the FilamentColors library. A spool is judged the way the warning judges the
 * loaded ones, by everything it mixes to with them over the object filament,
 * so "gets close" means the warning goes away once it is added.
 */
import type { Filament } from '../types'
import {
  apparentOverBase,
  buildFilamentMixPalette,
  hexToRgb,
  HUE_KEEP_GAP_FULL,
  MIX_CANDIDATE_LIMIT,
  mixEffectiveTd,
  rgbToOklab,
  type Lab,
} from './color'
import { swatchToFilament, type FilamentColorsSwatch } from './filamentColors'
import { MAX_FILAMENTS } from './limits'
import { materialFamily } from './materials'
import { findLoadedFilament, type MyFilament } from './myFilaments'
import { yieldToPage } from './yieldToPage'

/** A spool that isn't close is only worth naming if it is this much nearer. */
const MIN_GAIN = 3

/** Library colors with no measured TD lose ties: theirs is a guess. */
const UNMEASURED_PENALTY = 0.5

/** Screened spools re-judged with every mix, per color. */
const FINALISTS = 12

/** Loaded filaments a spool is screened with, so a full set stays quick. */
const SCREEN_WITH = 5

export type ColorSuggestion = {
  /** The out-of-reach color, as farColors reported it. */
  hex: string
  name: string
  /** Null when no spool is meaningfully nearer than what is loaded. */
  pick: {
    from: 'mine' | 'library'
    filament: MyFilament
    /** Whether the color is within reach once this is added. */
    reaches: boolean
  } | null
}

const distance = (a: Lab, b: Lab) => Math.hypot(a.L - b.L, a.a - b.a, a.b - b.b)

/** How near `filaments` get to each target, over `objectFilament`. */
function nearest(
  targets: readonly Lab[],
  filaments: Filament[],
  objectFilament: Filament | null,
  thicknessMm: number,
  limit: number,
): number[] {
  const objectColor = objectFilament?.color ?? '#CCCCCC'
  const out = targets.map(() => Infinity)
  for (const m of buildFilamentMixPalette(filaments, limit, { objectFilament, thicknessMm })) {
    const td = mixEffectiveTd(m.components, filaments)
    const look = rgbToOklab(hexToRgb(apparentOverBase(m.color, objectColor, td, thicknessMm)))
    targets.forEach((t, i) => {
      const d = distance(t, look)
      if (d < out[i]!) out[i] = d
    })
  }
  return out
}

/** One suggestion for each color, in the same order. Null if canceled. */
export async function suggestForColors(options: {
  colors: readonly { hex: string; name: string }[]
  filaments: Filament[]
  objectFilament: Filament | null
  thicknessMm: number
  myFilaments: readonly MyFilament[]
  library: readonly FilamentColorsSwatch[]
  isCancelled?: () => boolean
}): Promise<ColorSuggestion[] | null> {
  const { colors, filaments, objectFilament, thicknessMm, myFilaments, library, isCancelled } = options
  const targets = colors.map((c) => rgbToOklab(hexToRgb(c.hex)))
  const none = colors.map((c) => ({ ...c, pick: null }))
  if (!filaments.length || filaments.length >= MAX_FILAMENTS) return none

  // Only spools that print alongside the object filament.
  const family = materialFamily(objectFilament?.material || 'PLA')
  const prints = (f: Filament) => materialFamily(f.material || 'PLA') === family
  const mine = myFilaments.filter((m) => prints(m) && !findLoadedFilament(filaments, m))
  const loadedIds = new Set(filaments.map((f) => f.libraryId))
  const fromLibrary: MyFilament[] = library
    .filter((s) => !loadedIds.has(s.id))
    .map((s) => ({ ...swatchToFilament(s), id: `filamentcolors-${s.id}` }))
    .filter(prints)

  // The whole library is screened with halves, quarters and thirds, and with
  // the object filament plus the loaded ones nearest the wanted colors. The
  // finalists are then judged with everything.
  let partners = filaments
  if (filaments.length > SCREEN_WITH) {
    const base = objectFilament ?? filaments[0]!
    const solo = filaments
      .filter((f) => f.id !== base.id)
      .map((f) => ({ f, d: nearest(targets, [f], objectFilament, thicknessMm, 1) }))
    const chosen = new Set<Filament>()
    // Take turns, so each color gets partners.
    for (let rank = 0; chosen.size < SCREEN_WITH - 1 && rank < solo.length; rank++) {
      for (let i = 0; i < targets.length && chosen.size < SCREEN_WITH - 1; i++) {
        chosen.add([...solo].sort((a, b) => a.d[i]! - b.d[i]!)[rank]!.f)
      }
    }
    partners = [base, ...chosen]
  }
  const n = partners.length + 1
  const coarse = Math.min(MIX_CANDIDATE_LIMIT, n + (3 * n * (n - 1)) / 2 + (n * (n - 1) * (n - 2)) / 6)
  const now = nearest(targets, filaments, objectFilament, thicknessMm, MIX_CANDIDATE_LIMIT)

  let pauseAt = Date.now() + 30
  const best = async (spools: readonly MyFilament[]) => {
    const screened = targets.map(() => [] as { spool: MyFilament; d: number }[])
    for (const spool of spools) {
      const d = nearest(targets, [...partners, spool], objectFilament, thicknessMm, coarse)
      const penalty = spool.td == null && spool.source === 'filamentcolors' ? UNMEASURED_PENALTY : 0
      d.forEach((value, i) => {
        const list = screened[i]!
        list.push({ spool, d: value + penalty })
        list.sort((a, b) => a.d - b.d)
        if (list.length > FINALISTS) list.pop()
      })
      if (Date.now() >= pauseAt) {
        await yieldToPage()
        if (isCancelled?.()) return null
        pauseAt = Date.now() + 30
      }
    }
    return screened.map((list, i) => {
      let winner: { spool: MyFilament; d: number; score: number } | null = null
      for (const { spool } of list) {
        const [d] = nearest(
          [targets[i]!],
          [...filaments, spool],
          objectFilament,
          thicknessMm,
          MIX_CANDIDATE_LIMIT,
        )
        const penalty = spool.td == null && spool.source === 'filamentcolors' ? UNMEASURED_PENALTY : 0
        if (!winner || d! + penalty < winner.score) winner = { spool, d: d!, score: d! + penalty }
      }
      return winner
    })
  }

  const own = await best(mine)
  if (!own) return null
  // The library is only worth the search for colors no spool of the user's reaches.
  const needLibrary = own.some((w) => !w || w.d > HUE_KEEP_GAP_FULL)
  const lib = needLibrary ? await best(fromLibrary) : colors.map(() => null)
  if (!lib) return null

  return colors.map((c, i) => {
    const a = own[i] ?? null
    const b = lib[i] ?? null
    const reaches = (w: typeof a) => !!w && w.d <= HUE_KEEP_GAP_FULL
    // The user's own spool when it is good enough: nothing to buy.
    const winner = reaches(a) ? a : reaches(b) ? b : !b || (a && a.d <= b.d) ? a : b
    if (!winner || (!reaches(winner) && now[i]! - winner.d < MIN_GAIN)) return { ...c, pick: null }
    return {
      ...c,
      pick: {
        from: winner === a ? ('mine' as const) : ('library' as const),
        filament: winner.spool,
        reaches: reaches(winner),
      },
    }
  })
}
