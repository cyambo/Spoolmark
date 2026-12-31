/**
 * Which filament a slicer puts in each layer of a mix, and what that looks
 * like from above. On a flat face the eye sees the top layer, with the
 * layers under it showing through as far as its TD lets them: not the even
 * blend a mix gives on a wall, where every layer's edge is in view.
 */
import { apparentOverBase, filamentTd } from './color'
import type { Filament } from '../types'

/**
 * How a slicer picks a mix's filament for a layer.
 * - `bed`: by the layer number counted from the bed, modulo the mix's cycle
 *   (Snapmaker Orca).
 * - `turns`: each layer the mix prints in, the filament furthest behind its
 *   share goes next (Orca Slicer, Bambu Studio).
 */
export type MixCadence = 'bed' | 'turns'

export type MixComponent = { filamentIndex: number; ratio: number }

const gcd = (a: number, b: number): number => (b ? gcd(b, a % b) : a)

/** The smallest whole-number weights for a mix's ratios. */
export function mixWeights(ratios: number[]): number[] {
  // Palette ratios are eighths or thirds; 24 covers both exactly.
  const w = ratios.map((r) => Math.max(1, Math.round(r * 24)))
  const g = w.reduce(gcd)
  return w.map((v) => v / g)
}

/** Hands out `cycle` layers so each component stays closest to its share. */
function weightedSequence(weights: number[]): number[] {
  const cycle = weights.reduce((a, b) => a + b, 0)
  const given = weights.map(() => 0)
  return Array.from({ length: cycle }, (_, pos) => {
    let best = 0
    let bestScore = -Infinity
    weights.forEach((w, i) => {
      const score = ((pos + 1) * w) / cycle - given[i]!
      if (score > bestScore + 1e-9) {
        best = i
        bestScore = score
      }
    })
    given[best]!++
    return best
  })
}

/** Snapmaker Orca's repeating cycle: which component each layer of it gets. */
function bedCycle(components: MixComponent[]): number[] {
  if (components.length > 2) return weightedSequence(mixWeights(components.map((c) => c.ratio)))
  // Two filaments: the smaller share gets one layer, the larger a whole
  // number of them, and the first component's layers come first.
  const [a, b] = [components[0]!.ratio, components[1]!.ratio]
  const percentB = Math.round((b / (a + b)) * 100)
  const major = Math.max(percentB, 100 - percentB)
  const many = Math.max(1, Math.round(major / Math.max(1, 100 - major)))
  const [na, nb] = percentB >= 50 ? [1, many] : [many, 1]
  return [...Array<number>(na).fill(0), ...Array<number>(nb).fill(1)]
}

/**
 * The filament index of each of `count` layers, bottom to top. `firstLayer`
 * is the bottom one's layer number from the bed (0 = first), used by `bed`.
 */
export function mixLayerFilaments(
  components: MixComponent[],
  cadence: MixCadence,
  firstLayer: number,
  count: number,
): number[] {
  if (components.length === 1) return Array<number>(count).fill(components[0]!.filamentIndex)
  if (cadence === 'bed') {
    const cycle = bedCycle(components)
    return Array.from({ length: count }, (_, i) => {
      const at = (((firstLayer + i) % cycle.length) + cycle.length) % cycle.length
      return components[cycle[at]!]!.filamentIndex
    })
  }
  const total = components.reduce((a, c) => a + c.ratio, 0)
  const owed = components.map(() => 0)
  return Array.from({ length: count }, () => {
    components.forEach((c, i) => (owed[i]! += c.ratio / total))
    let next = 0
    for (let i = 1; i < owed.length; i++) if (owed[i]! > owed[next]! + 1e-9) next = i
    owed[next]!--
    return components[next]!.filamentIndex
  })
}

/**
 * A mix seen from above: its layers laid over `underHex` one by one. With
 * sub-layers every layer holds each filament, the higher slot on top.
 */
export function layeredMixHex(options: {
  components: MixComponent[]
  filaments: Filament[]
  underHex: string
  thicknessMm: number
  layerHeightMm: number
  cadence: MixCadence
  firstLayer: number
  sublayers: boolean
}): string {
  const { components, filaments, thicknessMm, layerHeightMm, cadence, firstLayer, sublayers } = options
  const count = Math.max(1, Math.floor(thicknessMm / layerHeightMm + 1e-6))
  // The last layer takes up what a whole number of layers leaves over.
  const heightOf = (i: number) => (i === count - 1 ? thicknessMm - layerHeightMm * (count - 1) : layerHeightMm)
  let seen = options.underHex
  const lay = (filamentIndex: number, mm: number) => {
    const f = filaments[filamentIndex]!
    seen = apparentOverBase(f.color, seen, filamentTd(f), mm)
  }
  if (sublayers && components.length > 1) {
    const bySlot = [...components].sort((a, b) => a.filamentIndex - b.filamentIndex)
    for (let i = 0; i < count; i++) for (const c of bySlot) lay(c.filamentIndex, heightOf(i) * c.ratio)
  } else {
    mixLayerFilaments(components, cadence, firstLayer, count).forEach((f, i) => lay(f, heightOf(i)))
  }
  return seen
}
