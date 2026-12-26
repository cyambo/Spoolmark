/**
 * Image colors the loaded filaments can't get close to. Print check is about
 * whether a sticker will print; this is about whether it will look like the
 * picture. Every mix of the filaments counts, however many Mix colors the
 * sticker uses, so what is reported needs another filament, not a slider.
 */
import type { Filament } from '../types'
import { cellColors } from './cellColors'
import {
  apparentOverBase,
  buildFilamentMixPalette,
  coverOver,
  hexToRgb,
  HUE_KEEP_GAP_FULL,
  MIX_CANDIDATE_LIMIT,
  mixEffectiveTd,
  rgbToHex,
  rgbToOklab,
  type Lab,
} from './color'
import { PRINT_ALPHA_MIN } from './limits'
import { stickerProjectionRes } from './stickerProjection'

/** A share of the sticker smaller than this isn't worth a warning (edges, specks). */
export const FAR_MIN_SHARE = 0.05

/** Far colors this close to each other are reported as one. */
const SAME_COLOR = 12

/** Colors named in the warning, biggest first. */
const MAX_NAMED = 3

export type FarColors = {
  /** Share of the printed cells whose color is out of reach (0–1). */
  share: number
  colors: { hex: string; name: string }[]
}

const distance = (a: Lab, b: Lab) => Math.hypot(a.L - b.L, a.a - b.a, a.b - b.b)

/** A plain word for a color, so the warning doesn't rest on the swatch alone. */
export function colorName(lab: Lab): string {
  const chroma = Math.hypot(lab.a, lab.b)
  if (chroma < 4) return lab.L < 30 ? 'black' : lab.L > 85 ? 'white' : 'gray'
  // OKLab hue angle, degrees: red ≈ 29, yellow ≈ 110, green ≈ 142, blue ≈ 264.
  const hue = ((Math.atan2(lab.b, lab.a) * 180) / Math.PI + 360) % 360
  if (hue < 10 || hue >= 340) return 'pink'
  if (hue < 45) return lab.L > 70 ? 'pink' : 'red'
  if (hue < 80) return lab.L < 60 ? 'brown' : 'orange'
  if (hue < 120) return lab.L < 60 ? 'olive' : 'yellow'
  if (hue < 170) return 'green'
  if (hue < 230) return 'teal'
  if (hue < 285) return 'blue'
  return 'purple'
}

export function farColors(options: {
  image: { width: number; height: number; data: ArrayLike<number> }
  filaments: Filament[]
  objectFilament: Filament | null
  thicknessMm: number
  widthMm: number
  heightMm: number
  cellMm: number
  smoothing: number
}): FarColors | null {
  const { image, filaments, objectFilament, thicknessMm, widthMm, heightMm, cellMm } = options
  if (!filaments.length) return null
  const { gridW, gridH } = stickerProjectionRes({ width: widthMm, height: heightMm, cellMm })
  const objectColor = objectFilament?.color ?? '#CCCCCC'
  const looks = buildFilamentMixPalette(filaments, MIX_CANDIDATE_LIMIT, {
    objectFilament,
    thicknessMm,
  }).map((m) =>
    rgbToOklab(
      hexToRgb(
        apparentOverBase(m.color, objectColor, mixEffectiveTd(m.components, filaments), thicknessMm),
      ),
    ),
  )
  const cells = cellColors(image, gridW, gridH, options.smoothing)
  // Far colors by cell color (16 levels a channel is finer than SAME_COLOR).
  const far = new Map<number, { count: number; hex: string; lab: Lab }>()
  const reach = new Map<number, boolean>()
  let printed = 0
  let missed = 0
  for (let o = 0; o < cells.length; o += 4) {
    const a = cells[o + 3]!
    if (a < PRINT_ALPHA_MIN) continue
    printed++
    const hex = coverOver(rgbToHex({ r: cells[o]!, g: cells[o + 1]!, b: cells[o + 2]! }), objectColor, a)
    const { r, g, b } = hexToRgb(hex)
    const key = ((r >> 4) << 8) | ((g >> 4) << 4) | (b >> 4)
    const lab = rgbToOklab({ r, g, b })
    let isFar = reach.get(key)
    if (isFar === undefined) {
      isFar = looks.every((l) => distance(lab, l) > HUE_KEEP_GAP_FULL)
      reach.set(key, isFar)
    }
    if (!isFar) continue
    missed++
    const entry = far.get(key)
    if (entry) entry.count++
    else far.set(key, { count: 1, hex, lab })
  }
  if (!printed || missed / printed < FAR_MIN_SHARE) return null
  const named: { hex: string; lab: Lab; name: string }[] = []
  for (const c of [...far.values()].sort((x, y) => y.count - x.count)) {
    const name = colorName(c.lab)
    if (named.some((n) => n.name === name || distance(n.lab, c.lab) < SAME_COLOR)) continue
    named.push({ hex: c.hex, lab: c.lab, name })
    if (named.length === MAX_NAMED) break
  }
  return { share: missed / printed, colors: named.map(({ hex, name }) => ({ hex, name })) }
}
