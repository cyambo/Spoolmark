/**
 * The calibration print: flat squares of every filament and every two-filament
 * mix at 75/25, 50/50 and 25/75, numbered, with a chart of the colors
 * Spoolmark expects, so a print can be held against what the match assumes.
 */
import * as THREE from 'three'
import { strToU8, zipSync, type Zippable } from 'fflate'
import { calibrationDepthMm, planCalibration, recipeLabel, type CalibrationPatch } from './calibrationPlan'
import { hexToRgb, rgbToLab } from './color'
import { buildBbsProjectSettings, package3mf, type ExportPart } from './export3mf'
import type { PrinterProfile } from './printerProfiles'
import type { Filament, SlicerTarget } from '../types'

const PATCH_MM = 10
const GAP_MM = 3
const DIGIT_H = 4
const DIGIT_W = 2.4
/** Two lines of a 0.4 mm nozzle, so the digits survive slicing. */
const STROKE = 0.8
const BASE_MM = 2

/** 3 × 5 digits, top row first; each set cell is one STROKE square. */
const DIGITS = [
  '111101101101111', '010110010010111', '111001111100111', '111001111001111', '101101111001001',
  '111100111001111', '111100111101111', '111001001001001', '111101111101111', '111101111001111',
]

/** Rectangles [x0, y0, x1, y1] spelling `n`, its lower left corner at x, y. */
export function digitRects(n: number, x: number, y: number): [number, number, number, number][] {
  const out: [number, number, number, number][] = []
  ;[...String(n)].forEach((ch, i) => {
    const bits = DIGITS[Number(ch)]!
    const left = x + i * (DIGIT_W + STROKE)
    for (let row = 0; row < 5; row++) {
      // Set cells side by side are one rectangle.
      for (let col = 0; col < 3; col++) {
        if (bits[row * 3 + col] !== '1') continue
        let end = col + 1
        while (end < 3 && bits[row * 3 + end] === '1') end++
        const top = y + DIGIT_H - row * STROKE
        out.push([left + col * STROKE, top - STROKE, left + end * STROKE, top])
        col = end
      }
    }
  })
  return out
}

/** A box, a hair small so neighbors never share vertices. */
function box([x0, y0, x1, y1]: [number, number, number, number], z0: number, z1: number): number[] {
  const e = 0.001
  const g = new THREE.BoxGeometry(x1 - x0 - 2 * e, y1 - y0 - 2 * e, z1 - z0 - 2 * e)
  g.translate((x0 + x1) / 2, (y0 + y1) / 2, (z0 + z1) / 2)
  const flat = g.toNonIndexed()
  const out = Array.from(flat.getAttribute('position').array)
  g.dispose()
  flat.dispose()
  return out
}

function geometryOf(positions: number[]): THREE.BufferGeometry {
  const g = new THREE.BufferGeometry()
  g.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3))
  return g
}

/** The filament that stands out most from the plate, for the numbers. */
function labelFilament(filaments: Filament[], objectIndex: number): number {
  const lightness = (f: Filament) => rgbToLab(hexToRgb(f.color)).L
  const base = lightness(filaments[objectIndex]!)
  return filaments.reduce(
    (best, f, i) => (Math.abs(lightness(f) - base) > Math.abs(lightness(filaments[best]!) - base) ? i : best),
    objectIndex,
  )
}

const columnsFor = (count: number) => Math.ceil(Math.sqrt(count))

export type CalibrationOptions = {
  filaments: Filament[]
  objectFilament: Filament | null
  slicer: Exclude<SlicerTarget, 'prusa'>
  layerHeightMm: number
  printer?: PrinterProfile | null
  nozzleMm?: number
}

/** One plate's 3MF: patches and numbers sunk flush into a plate of the object filament. */
function plate3mf(patches: CalibrationPatch[], plateNumber: number, options: CalibrationOptions): Uint8Array {
  const { filaments, slicer, printer = null, nozzleMm = 0.4 } = options
  const objectIndex = Math.max(0, filaments.findIndex((f) => f.id === options.objectFilament?.id))
  const depth = calibrationDepthMm(options.layerHeightMm)
  const cols = columnsFor(patches.length)
  const rows = Math.ceil(patches.length / cols)
  const cellW = PATCH_MM + GAP_MM
  const cellH = PATCH_MM + DIGIT_H + 1 + GAP_MM
  const header = DIGIT_H + GAP_MM
  const width = cols * cellW + GAP_MM
  const height = rows * cellH + GAP_MM + header
  const z0 = BASE_MM - depth

  // Pure filaments keep their own slots (filament i is slot i + 1); mixes follow.
  const pures = patches.filter((p) => p.mix.isPure).map((p) => p.mix)
  const slots = [...pures, ...patches.filter((p) => !p.mix.isPure).map((p) => p.mix)]
  const bySlot = new Map<number, number[]>()
  const add = (slot: number, rect: [number, number, number, number]) => {
    const list = bySlot.get(slot) ?? []
    list.push(...box(rect, z0, BASE_MM))
    bySlot.set(slot, list)
  }
  const ink = labelFilament(filaments, objectIndex) + 1
  for (const rect of digitRects(plateNumber, GAP_MM, height - header)) add(ink, rect)
  patches.forEach((p, i) => {
    const x = GAP_MM + (i % cols) * cellW
    const top = height - header - GAP_MM - Math.floor(i / cols) * cellH
    add(slots.indexOf(p.mix) + 1, [x, top - PATCH_MM, x + PATCH_MM, top])
    for (const rect of digitRects(p.number, x, top - PATCH_MM - 1 - DIGIT_H)) add(ink, rect)
  })

  const name = `calibration-${plateNumber}`
  const parts: ExportPart[] = [
    { name, extruder: objectIndex + 1, geometry: geometryOf(box([0, 0, width, height], 0, BASE_MM)) },
    ...[...bySlot]
      .sort((a, b) => a[0] - b[0])
      .map(([slot, positions]) => ({ name: `${name}-slot-${slot}`, extruder: slot, geometry: geometryOf(positions) })),
  ]
  const settings = buildBbsProjectSettings(filaments, slots, slicer, printer, nozzleMm)
  const bytes = package3mf({
    objectName: name,
    parts,
    slicer,
    printer,
    extraMetadata: { 'project_settings.config': JSON.stringify(settings, null, 2) },
  })
  for (const p of parts) p.geometry.dispose()
  return bytes
}

const escapeXml = (s: string) =>
  s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;')

/** The expected colors in the plates' own layout, with each square's recipe. */
export function calibrationChart(plates: CalibrationPatch[][], options: CalibrationOptions): string {
  const rowH = 40
  const width = 520
  let y = 0
  const body: string[] = []
  plates.forEach((patches, p) => {
    y += 30
    body.push(`<text x="10" y="${y}" font-weight="bold">Plate ${p + 1}</text>`)
    y += 10
    for (const { number, mix } of patches) {
      const color = mix.apparentColor ?? mix.color
      body.push(
        `<rect x="10" y="${y}" width="32" height="32" fill="${color}" stroke="#888"/>`,
        `<text x="52" y="${y + 21}">${number}. ${escapeXml(recipeLabel(mix, options.filaments))} (${color})</text>`,
      )
      y += rowH
    }
  })
  return `<svg xmlns="http://www.w3.org/2000/svg" width="${width}" height="${y + 10}" font-family="sans-serif" font-size="13">
<rect width="100%" height="100%" fill="#fff"/>
${body.join('\n')}
</svg>
`
}

/** A zip of one 3MF per plate and the chart of expected colors. */
export function buildCalibrationZip(options: CalibrationOptions): { bytes: Uint8Array; plates: number } {
  const plan = planCalibration(options.filaments, options.objectFilament, options.slicer, options.layerHeightMm)
  if ('unavailable' in plan) throw new Error(plan.unavailable)
  const n = plan.plates.length
  const files: Zippable = { 'expected-colors.svg': strToU8(calibrationChart(plan.plates, options)) }
  plan.plates.forEach((patches, i) => {
    // Already compressed.
    files[`calibration-${i + 1}-of-${n}.3mf`] = [plate3mf(patches, i + 1, options), { level: 0 }]
  })
  return { bytes: zipSync(files), plates: n }
}
