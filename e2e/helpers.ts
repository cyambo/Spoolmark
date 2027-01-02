/**
 * Shared steps for the end-to-end specs: open the app, load a model, place
 * a sticker, download an export.
 */
import { expect, type Page } from '@playwright/test'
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
      'spoolmark.filamentQuestionSeen',
    ]) {
      localStorage.setItem(key, '1')
    }
  })
  await page.goto('/')
  // The app is up (and its keyboard shortcuts listening) once the model panel shows.
  await expect(page.locator('[data-panel="model"]')).toBeVisible()
}

export async function loadModel(page: Page, file = BENCHY) {
  await page.locator('.sidebar-left input[type=file][accept^=".stl"]').setInputFiles(file)
  const name = file.split('/').pop()!.replace(/\.\w+$/, '')
  await expect(page.locator('.sidebar-left .meta', { hasText: name })).toBeVisible()
}

/** Turn to the top view, for specs that click at known places on a model. */
export async function topView(page: Page) {
  // Once the model is in and zoomed to fit, so nothing moves under a later click.
  await page.waitForFunction(() =>
    (globalThis as unknown as { __spoolmark: { getGeometry(): unknown } }).__spoolmark.getGeometry(),
  )
  await page.waitForTimeout(500)
  await page.keyboard.press('Numpad7')
  await page.waitForTimeout(600)
}

/** Wait until the autosave in this browser holds `stickers` stickers. */
export async function waitForAutosave(page: Page, stickers: number) {
  await expect
    .poll(() =>
      page.evaluate(
        () =>
          new Promise<number>((resolve) => {
            const open = indexedDB.open('spoolmark', 1)
            open.onsuccess = () => {
              const get = open.result.transaction('autosave').objectStore('autosave').get('project')
              get.onsuccess = () => {
                open.result.close()
                resolve(get.result ? JSON.parse(get.result).stickers.length : 0)
              }
            }
          }),
      ),
    )
    .toBe(stickers)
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

/**
 * Pick an image and click the model with it `stamps` times, at (fx + 0.1·i, fy).
 * `fallback` points are tried in turn when a click misses (holes, thin parts).
 */
export async function placeSticker(
  page: Page,
  stamps = 1,
  options: { at?: [number, number]; fallback?: [number, number][]; step?: number } = {},
) {
  const [fx, fy] = options.at ?? [0.45, 0.5]
  await page.locator('.menubar ~ input[type=file][accept^="image/png"], .menubar input[type=file][accept^="image/png"]').setInputFiles(CHECKER)
  // Choose colors shows the image at a few Mix colors settings first.
  await page.getByRole('button', { name: 'Place sticker' }).click()
  await expect(page.getByRole('button', { name: 'Cancel placement' })).toBeVisible()
  for (let i = 0; i < stamps; i++) {
    const done = page.getByRole('button', { name: `Done placing (${i + 1})` })
    const points: [number, number][] = [[fx + i * (options.step ?? 0.1), fy], ...(options.fallback ?? [])]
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
  return downloadFrom(page, () => page.getByRole('button', { name: button }).click())
}

/** Download through File › Export…, which closes the window. */
export async function downloadExport(page: Page, button: string | RegExp) {
  await menuCommand(page, 'File', 'Export')
  const file = await download(page, button)
  await expect(page.locator('dialog[open]')).toHaveCount(0)
  return file
}

/** Accept the offered name when a save asks for one (only the first does). */
export async function confirmProjectName(page: Page) {
  const dialog = page.getByRole('dialog', { name: 'Save project' })
  if (await dialog.isVisible()) await dialog.getByRole('button', { name: 'Save', exact: true }).click()
}

export async function saveProject(page: Page) {
  return downloadFrom(page, async () => {
    await menuCommand(page, 'File', 'Save project(?! as)')
    await confirmProjectName(page)
  })
}

async function downloadFrom(page: Page, start: () => Promise<void>) {
  const [file] = await Promise.all([page.waitForEvent('download'), start()])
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

/** Open a sticker's Color or Settings view from its row (the first row unless told). */
export async function openStickerSettings(page: Page, button: 'Color' | 'Settings', nth = 0) {
  const row = page.locator('.sticker-list > li').nth(nth)
  await row.getByRole('button', { name: button, exact: true }).click()
  const dialog = page.getByRole('region', { name: button === 'Color' ? 'Color' : 'Sticker settings' })
  await expect(dialog).toBeVisible()
  return dialog
}

/** Close a sticker's Color or Settings view. */
export async function closeStickerSettings(page: Page) {
  await page.locator('.sticker-view').getByRole('button', { name: 'Done' }).click()
  await expect(page.locator('.sticker-view')).toHaveCount(0)
}

/** Open the Printer settings window from the Printer menu. */
export async function openPrinterSettings(page: Page) {
  await menuCommand(page, 'Printer', 'Printer settings')
  await expect(page.getByRole('dialog', { name: 'Printer settings' })).toBeVisible()
}

export async function closePrinterSettings(page: Page) {
  const dialog = page.getByRole('dialog', { name: 'Printer settings' })
  await dialog.getByRole('button', { name: 'Done', exact: true }).click()
  await expect(dialog).toBeHidden()
}
