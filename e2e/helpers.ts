/**
 * Shared steps for the end-to-end specs: open the app, load a model, place
 * a sticker, download an export.
 */
import { expect, type Page } from '@playwright/test'
import { strFromU8, unzipSync } from 'fflate'
import fs from 'node:fs'

export const BENCHY = 'testdata/fixtures/benchy.stl'
export const CHECKER = 'testdata/fixtures/stickers/checker.png'

export function watchErrors(page: Page) {
  const errors: string[] = []
  page.on('pageerror', (e) => errors.push(String(e)))
  page.on('console', (m) => {
    if (m.type() === 'error') errors.push(m.text())
  })
  return errors
}

export async function openApp(page: Page) {
  // Skip the first-visit notices, the setup and the tour.
  await page.addInitScript(() => {
    for (const key of [
      'spoolmark.alphaNoticeSeen',
      'spoolmark.mobileNoticeSeen',
      'spoolmark.setupSeen',
      'spoolmark.tourSeen',
    ]) {
      localStorage.setItem(key, '1')
    }
  })
  await page.goto('/')
  // The app is up (and its keyboard shortcuts listening) once the model panel shows.
  await expect(page.getByRole('button', { name: 'Upload STL / OBJ / 3MF' })).toBeVisible()
}

export async function loadModel(page: Page, file = BENCHY) {
  await page.locator('.sidebar-left input[type=file][accept^=".stl"]').setInputFiles(file)
  const name = file.split('/').pop()!.replace(/\.\w+$/, '')
  await expect(page.locator('.sidebar-left .meta', { hasText: name })).toBeVisible()
  await expect(page.getByRole('button', { name: 'Add sticker image' })).toBeEnabled()
}

/** Click the model at (fx, fy), fractions of the view. */
export async function clickModel(page: Page, fx = 0.5, fy = 0.5) {
  const box = (await page.locator('canvas').first().boundingBox())!
  const x = box.x + box.width * fx
  const y = box.y + box.height * fy
  // Hover first: placement follows the hover point, as with a real mouse.
  await page.mouse.move(x - 10, y)
  await page.mouse.move(x, y)
  await page.mouse.click(x, y)
}

/** An image on disk, or one made up by the test. */
type StickerFile = string | { name: string; mimeType: string; buffer: Buffer }

export const svgFile = (name: string, svg: string): StickerFile => ({
  name: `${name}.svg`,
  mimeType: 'image/svg+xml',
  buffer: Buffer.from(svg),
})

/** A checkerboard with only its red squares drawn: the others are clear. */
export const CLEAR_CHECKER = svgFile(
  'clear-checker',
  `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 8 8" fill="#d00">${Array.from({ length: 32 }, (_, i) => {
    const y = Math.floor(i / 4)
    return `<rect x="${(i % 4) * 2 + (y % 2)}" y="${y}" width="1" height="1"/>`
  }).join('')}</svg>`,
)

/** Type a text sticker and click the model with it at (fx, fy). */
export async function placeText(page: Page, text: string, [fx, fy]: [number, number]) {
  await page.getByRole('button', { name: 'Add text sticker' }).click()
  await page.getByPlaceholder('Name, logo wordmark…').first().fill(text)
  await page.getByRole('button', { name: 'Place text' }).click()
  await expect(page.getByRole('button', { name: 'Cancel placement' })).toBeVisible()
  await clickModel(page, fx, fy)
  await expect(page.getByRole('button', { name: 'Done placing (1)' })).toBeVisible()
  await page.keyboard.press('Escape')
}

/**
 * Pick an image and click the model with it `stamps` times, at (fx + 0.1·i, fy).
 * `fallback` points are tried in turn when a click misses (holes, thin parts).
 */
export async function placeSticker(
  page: Page,
  stamps = 1,
  options: { at?: [number, number]; fallback?: [number, number][]; file?: StickerFile } = {},
) {
  const [fx, fy] = options.at ?? [0.45, 0.5]
  await page.locator('input[type=file][accept^="image/png"]').setInputFiles(options.file ?? CHECKER)
  // Choose colors shows the image at a few Mix colors settings first.
  await page.getByRole('button', { name: 'Place sticker' }).click()
  await expect(page.getByRole('button', { name: 'Cancel placement' })).toBeVisible()
  for (let i = 0; i < stamps; i++) {
    const done = page.getByRole('button', { name: `Done placing (${i + 1})` })
    const points: [number, number][] = [[fx + i * 0.1, fy], ...(options.fallback ?? [])]
    for (const [x, y] of points) {
      await clickModel(page, x, y)
      const landed = await done.waitFor({ timeout: 3_000 }).then(
        () => true,
        () => false,
      )
      if (landed) break
    }
    await expect(done).toBeVisible()
  }
  await page.keyboard.press('Escape')
}

/** How many stickers there are (the dev build's test hook). */
export const stickerCount = (page: Page) =>
  page.evaluate(() => (globalThis as unknown as { __spoolmark: { getStickers(): unknown[] } }).__spoolmark.getStickers().length)

export async function download(page: Page, button: string | RegExp) {
  const [file] = await Promise.all([
    page.waitForEvent('download'),
    page.getByRole('button', { name: button }).click(),
  ])
  const path = await file.path()
  return { name: file.suggestedFilename(), bytes: new Uint8Array(fs.readFileSync(path)) }
}


type DevApi = {
  getStickers(): { id: string }[]
  updateSticker(id: string, patch: Record<string, unknown>): void
}

/** Change every sticker through the dev build's test hook. */
export async function updateAllStickers(page: Page, patch: Record<string, unknown>) {
  await page.evaluate((p) => {
    const api = (globalThis as unknown as { __spoolmark: DevApi }).__spoolmark
    for (const s of api.getStickers()) api.updateSticker(s.id, p)
  }, patch)
}

/** Run a command from the menu bar, e.g. menuCommand(page, 'Edit', 'Undo'). */
export async function menuCommand(page: Page, menu: string, item: string) {
  await page.getByRole('menuitem', { name: menu, exact: true }).click()
  // An item's name includes its shortcut ("Undo Ctrl+Z"), so match the start.
  await page.getByRole('menu', { name: menu }).getByRole('menuitem', { name: new RegExp(`^${item}`) }).click()
}

export interface Part {
  name: string
  extruder: number
  /** mm³ */
  volume: number
}

/** A PrusaSlicer 3MF's parts, from Slic3r_PE_model.config, with their mesh volumes. */
export function partsOf(threeMf: Uint8Array): Part[] {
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
