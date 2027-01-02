/**
 * Slice real exports: put stickers on models in the app, download the
 * PrusaSlicer 3MF, slice it with the PrusaSlicer command line, and check that
 * every sticker color prints about as much plastic as its part holds. A
 * sticker the slicer drops (too thin, carved away by the model, broken mesh)
 * comes out near zero.
 *
 * Skipped when `prusa-slicer` is not on PATH (CI installs it: the `slicer`
 * job). Run on its own with: npm run test:slicer
 */
import { expect, test, type Page } from '@playwright/test'
import { strFromU8, unzipSync } from 'fflate'
import { spawnSync } from 'node:child_process'
import fs from 'node:fs'
import {
  BENCHY,
  closePrinterSettings,
  downloadExport,
  loadModel,
  openApp,
  openPrinterSettings,
  placeSticker,
  updateAllStickers,
  watchErrors,
  clickModel,
  topView,
} from './helpers.ts'

const SLICER = process.env.PRUSA_SLICER ?? 'prusa-slicer'
const haveSlicer = spawnSync(SLICER, ['--help'], { stdio: 'ignore' }).status === 0
const FILAMENT_MM2 = Math.PI * (1.75 / 2) ** 2

/** A grayscale map for the Relief scenarios, as the app holds images. */
const RELIEF_MAP = `data:image/png;base64,${fs.readFileSync('testdata/fixtures/stickers/brain_grad.png').toString('base64')}`

/** Least share of a sticker part's volume the slicer must print. */
const MIN_PRINTED = 0.5

interface Part {
  name: string
  extruder: number
  /** mm³ */
  volume: number
}

/** The 3MF's parts, from Slic3r_PE_model.config, with their mesh volumes. */
function partsOf(threeMf: Uint8Array): Part[] {
  const zip = unzipSync(threeMf)
  const model = strFromU8(zip['3D/3dmodel.model']!)
  const config = strFromU8(zip['Metadata/Slic3r_PE_model.config']!)
  const vertices = [...model.matchAll(/<vertex x="([^"]+)" y="([^"]+)" z="([^"]+)"/g)].map((m) => [
    Number(m[1]),
    Number(m[2]),
    Number(m[3]),
  ])
  const triangles = [...model.matchAll(/<triangle v1="(\d+)" v2="(\d+)" v3="(\d+)"/g)].map((m) => [
    Number(m[1]),
    Number(m[2]),
    Number(m[3]),
  ])
  const parts: Part[] = []
  for (const m of config.matchAll(/<volume firstid="(\d+)" lastid="(\d+)">([\s\S]*?)<\/volume>/g)) {
    const meta = (key: string) => m[3]!.match(new RegExp(`key="${key}" value="([^"]*)"`))?.[1] ?? ''
    let volume = 0
    for (let t = Number(m[1]); t <= Number(m[2]); t++) {
      const [a, b, c] = triangles[t]!.map((i) => vertices[i]!)
      volume +=
        (a![0]! * (b![1]! * c![2]! - b![2]! * c![1]!) -
          a![1]! * (b![0]! * c![2]! - b![2]! * c![0]!) +
          a![2]! * (b![0]! * c![1]! - b![1]! * c![0]!)) /
        6
    }
    parts.push({ name: meta('name'), extruder: Number(meta('extruder')), volume })
  }
  return parts
}

/**
 * A bed far larger than any fixture, centered on the origin: these specs check
 * that every part prints, not that the model fits a printer. Newer
 * PrusaSlicer (2.9) writes no G-code for an object outside the bed (the
 * 300 mm huge_block on the default one), without failing.
 */
const BED_MM = 1000
const BED_ARGS = [
  '--bed-shape',
  [
    [-1, -1],
    [1, -1],
    [1, 1],
    [-1, 1],
  ]
    .map(([x, y]) => `${(x! * BED_MM) / 2}x${(y! * BED_MM) / 2}`)
    .join(','),
  '--max-print-height',
  String(BED_MM),
]

/** Slice with one 0.4 mm nozzle per extruder; plastic used per extruder (mm³). */
function slice(file: string, extruders: number): number[] {
  const gcode = file.replace(/\.3mf$/, '.gcode')
  const run = spawnSync(
    SLICER,
    [
      '--export-gcode',
      '--nozzle-diameter',
      Array(extruders).fill('0.4').join(','),
      '--use-relative-e-distances',
      ...BED_ARGS,
      '-o',
      gcode,
      file,
    ],
    { encoding: 'utf8', timeout: 240_000 },
  )
  if (run.status !== 0 || !fs.existsSync(gcode)) {
    const said = `${run.stdout ?? ''}\n${run.stderr ?? ''}`.trim().split('\n').slice(-15).join('\n')
    throw new Error(`${SLICER} wrote no G-code (exit ${run.status ?? run.signal}):\n${said}`)
  }
  const used = fs.readFileSync(gcode, 'utf8').match(/^; filament used \[mm\] = (.+)$/m)
  expect(used, 'G-code reports filament used').toBeTruthy()
  return used![1]!.split(',').map((mm) => Number(mm) * FILAMENT_MM2)
}

/** Export the PrusaSlicer 3MF, slice it, and check every part prints. */
async function sliceAndCheck(page: Page, label: string) {
  const threeMf = await downloadExport(page, /^Download 3MF for/)
  const file = test.info().outputPath(`${label}.3mf`)
  fs.writeFileSync(file, threeMf.bytes)
  const parts = partsOf(threeMf.bytes)
  expect(parts.length, 'the model and at least one sticker part').toBeGreaterThanOrEqual(2)
  const extruders = Math.max(...parts.map((p) => p.extruder))
  const used = slice(file, extruders)

  const meshByExtruder = new Map<number, number>()
  for (const p of parts) meshByExtruder.set(p.extruder, (meshByExtruder.get(p.extruder) ?? 0) + p.volume)
  const base = parts[0]!
  const report = [...meshByExtruder].map(
    ([e, v]) => `T${e - 1}: mesh ${v.toFixed(1)} mm³, sliced ${used[e - 1]!.toFixed(1)} mm³`,
  )
  test.info().annotations.push({ type: label, description: report.join('; ') })

  expect(used[base.extruder - 1]!, `${label}: the model prints`).toBeGreaterThan(base.volume * 0.2)
  for (const [extruder, volume] of meshByExtruder) {
    if (extruder === base.extruder) continue
    expect(volume, `${label}: T${extruder - 1} part has volume`).toBeGreaterThan(0)
    expect(used[extruder - 1]! / volume, `${label}: T${extruder - 1} printed share (${report.join('; ')})`).toBeGreaterThan(
      MIN_PRINTED,
    )
  }
  for (let e = 1; e <= used.length; e++) {
    if (!meshByExtruder.has(e)) expect(used[e - 1]!, `${label}: T${e - 1} has no part`).toBeLessThan(0.01)
  }
}

/**
 * Benchy from the top: the middle of the view is the chimney, whose
 * lip and hole no sticker prints well. This is near the edge of the cabin
 * roof, so the sticker runs over the edge and down the cabin wall.
 */
const BENCHY_CABIN: [number, number] = [0.7, 0.45]

/** Points round the middle of the view to try when a click finds a hole. */
const AROUND: [number, number][] = [
  [0.4, 0.5],
  [0.6, 0.5],
  [0.5, 0.42],
  [0.5, 0.58],
  [0.35, 0.45],
]

async function setUp(page: Page, model: string) {
  const errors = watchErrors(page)
  await openApp(page)
  await openPrinterSettings(page)
  await page.getByRole('button', { name: 'Prusa', exact: true }).click()
  await closePrinterSettings(page)
  await loadModel(page, model)
  await topView(page)
  return errors
}

test.describe('slicer', () => {
  test.skip(!haveSlicer, `${SLICER} is not installed`)

  test('color painted on the model prints in its filament', async ({ page }) => {
    const errors = await setUp(page, 'testdata/fixtures/shapes/terraces.stl')
    await page.keyboard.press('k')
    await page.getByRole('button', { name: 'Fill', exact: true }).click()
    await clickModel(page, 0.5, 0.5)
    await expect(page.getByRole('button', { name: 'Clear paint' })).toBeEnabled()
    await page.keyboard.press('Escape')
    const threeMf = await downloadExport(page, /^Download 3MF for/)
    const file = test.info().outputPath('painted.3mf')
    fs.writeFileSync(file, threeMf.bytes)
    const model = strFromU8(unzipSync(threeMf.bytes)['3D/3dmodel.model']!)
    const codes = new Set([...model.matchAll(/mmu_segmentation="([^"]+)"/g)].map((m) => m[1]))
    expect([...codes], 'one filament painted').toHaveLength(1)
    const extruder = { '4': 1, '8': 2, '0C': 3 }[[...codes][0]!]!
    const used = slice(file, 3)
    test.info().annotations.push({ type: 'used', description: used.join(', ') })
    expect(used[extruder - 1]!, `painted filament T${extruder - 1} prints (${used.join(', ')})`).toBeGreaterThan(10)
    expect(errors).toEqual([])
  })

  const benchyScenarios: [string, Record<string, unknown>][] = [
    ['wrap-on-top', {}],
    ['project-on-top', { mapping: 'project' }],
    // Wrapped, the sticker runs down the cabin wall, where a pocket shallower
    // than two nozzle widths is a skin the slicer only partly fills: go 1 mm deep.
    ['flush', { mode: 'inset', insetMm: 1 }],
    ['project-flush', { mapping: 'project', mode: 'inset' }],
    ['chamfer', { chamferMm: 0.6, raiseMm: 0.6}],
    ['thick-fine-cells', { raiseMm: 1, cellMm: 0.2 }],
    // Relief: the top follows a map, from 0.2 mm up to 1 mm. The slicer must
    // still print the whole part, whatever the heights.
    ['flat-1mm', { raiseMm: 1 }],
    ['relief-brightness', { raiseMm: 1, relief: { source: 'luminance' } }],
    ['relief-inverted', { raiseMm: 1, relief: { source: 'luminance', invert: true, baseMm: 0.3 } }],
    ['relief-map', { raiseMm: 1, relief: { source: 'image', imageDataUrl: RELIEF_MAP } }],
    ['relief-project-chamfer', { mapping: 'project', raiseMm: 1, chamferMm: 0.5, relief: { source: 'luminance' } }],
  ]
  for (const [label, patch] of benchyScenarios) {
    test(`benchy ${label}`, async ({ page }) => {
      const errors = await setUp(page, BENCHY)
      await placeSticker(page, 1, { at: BENCHY_CABIN })
      await updateAllStickers(page, patch)
      await sliceAndCheck(page, `benchy-${label}`)
      expect(errors).toEqual([])
    })
  }

  test('benchy two stamps merged', async ({ page }) => {
    const errors = await setUp(page, BENCHY)
    // Two spots on the flat of the roof.
    await placeSticker(page, 2, { at: [0.466, 0.5], step: 0.068 })
    await page.getByRole('button', { name: 'Merge into one' }).click()
    await sliceAndCheck(page, 'benchy-stamps')
    expect(errors).toEqual([])
  })

  for (const model of ['thin_plate', 'gear', 'noisy_sphere', 'huge_block', 'ribbed_block', 'tiny_cube']) {
    test(`${model} wrap on top`, async ({ page }) => {
      const errors = await setUp(page, `testdata/fixtures/models/${model}.stl`)
      // Off center first: the plate and the gear have holes in the middle.
      await placeSticker(page, 1, { at: [0.5, 0.5], fallback: AROUND })
      await sliceAndCheck(page, model)
      expect(errors).toEqual([])
    })
  }
})
