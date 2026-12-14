import type { Filament, FilamentMix, Sticker } from '../types'

/**
 * A mix recipe keyed by filament ids (not slot indices), so a pin keeps
 * meaning the same colour when filaments are reordered, and stops applying
 * once one of its filaments is removed. Null if a component has no filament.
 */
export function mixKey(mix: FilamentMix, filaments: Filament[]): string | null {
  const parts: string[] = []
  for (const c of mix.components) {
    const f = filaments[c.filamentIndex]
    if (!f) return null
    parts.push(`${f.id}:${c.ratio.toFixed(4)}`)
  }
  return parts.sort().join('|')
}

/**
 * Apply a sticker's colour pins to the mixes its automatic match chose.
 * Returns the mixes to print with (the chosen ones, then any pin target that
 * wasn't among them, taken from `palette`) and, per chosen mix, the index of
 * the mix its cells print in. Pins are one step: "print A as B" moves A's
 * cells only; cells matched to B follow B's own pin.
 */
export function applyColorPins(
  chosen: FilamentMix[],
  palette: FilamentMix[],
  pins: Record<string, string> | undefined,
  filaments: Filament[],
): { mixes: FilamentMix[]; target: Int16Array } {
  const target = new Int16Array(chosen.length)
  for (let i = 0; i < chosen.length; i++) target[i] = i
  if (!pins || !Object.keys(pins).length) return { mixes: chosen, target }

  const mixes = [...chosen]
  const indexByKey = new Map<string, number>()
  mixes.forEach((m, i) => {
    const key = mixKey(m, filaments)
    if (key) indexByKey.set(key, i)
  })
  const paletteByKey = new Map<string, FilamentMix>()
  for (const m of palette) {
    const key = mixKey(m, filaments)
    if (key && !paletteByKey.has(key)) paletteByKey.set(key, m)
  }

  for (let i = 0; i < chosen.length; i++) {
    const from = mixKey(chosen[i]!, filaments)
    const to = from ? pins[from] : undefined
    if (!to || to === from) continue
    let j = indexByKey.get(to)
    if (j == null) {
      const mix = paletteByKey.get(to)
      if (!mix) continue
      j = mixes.length
      mixes.push(mix)
      indexByKey.set(to, j)
    }
    target[i] = j
  }
  return { mixes, target }
}

/** Pins with `from` set to `to` (or cleared when `to` is null / the same colour). */
export function withColorPin(
  pins: Record<string, string> | undefined,
  from: string,
  to: string | null,
): Record<string, string> | undefined {
  const next = { ...(pins ?? {}) }
  if (!to || to === from) delete next[from]
  else next[from] = to
  return Object.keys(next).length ? next : undefined
}

/**
 * The pure mix of a sticker's chosen single filament (`solidFilamentId`), from
 * `palette`, or null when it has none or that filament is gone.
 */
export function solidFilamentMix(
  sticker: Pick<Sticker, 'solidFilamentId'>,
  palette: FilamentMix[],
  filaments: Filament[],
): FilamentMix | null {
  if (!sticker.solidFilamentId) return null
  const index = filaments.findIndex((f) => f.id === sticker.solidFilamentId)
  if (index < 0) return null
  return (
    palette.find(
      (m) => m.isPure && m.components.length === 1 && m.components[0]!.filamentIndex === index,
    ) ?? null
  )
}
