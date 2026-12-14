/**
 * The main path through the app, the way a person uses it: load a model, put a
 * sticker on it, change it, undo, export 3MF and GLB, save the project and
 * open it again. Fails on any console error along the way.
 */
import { expect, test, type Page } from '@playwright/test'
import { unzipSync, strFromU8 } from 'fflate'
import fs from 'node:fs'

const BENCHY = 'public/fixtures/benchy.stl'
const CHECKER = 'public/fixtures/stickers/checker.png'

function watchErrors(page: Page) {
  const errors: string[] = []
  page.on('pageerror', (e) => errors.push(String(e)))
  page.on('console', (m) => {
    if (m.type() === 'error') errors.push(m.text())
  })
  return errors
}

async function openApp(page: Page) {
  // Skip the first-visit alpha notice.
  await page.addInitScript(() => localStorage.setItem('spoolmark.alphaNoticeSeen', '1'))
  await page.goto('/')
  // The app is up (and its keyboard shortcuts listening) once the model panel shows.
  await expect(page.getByRole('button', { name: 'Upload STL / OBJ / 3MF' })).toBeVisible()
}

async function loadModel(page: Page) {
  await page.locator('input[type=file][accept^=".stl"]').setInputFiles(BENCHY)
  await expect(page.locator('.sidebar-left .meta', { hasText: 'benchy' })).toBeVisible()
  await expect(page.getByRole('button', { name: 'Add sticker image' })).toBeEnabled()
}

/** Click the model at (fx, fy), fractions of the view. */
async function clickModel(page: Page, fx = 0.5, fy = 0.5) {
  const box = (await page.locator('canvas').first().boundingBox())!
  const x = box.x + box.width * fx
  const y = box.y + box.height * fy
  // Hover first: placement follows the hover point, as with a real mouse.
  await page.mouse.move(x - 10, y)
  await page.mouse.move(x, y)
  await page.mouse.click(x, y)
}

/** Pick an image and click the model with it `stamps` times. */
async function placeSticker(page: Page, stamps = 1) {
  await page.locator('input[type=file][accept^="image/png"]').setInputFiles(CHECKER)
  await expect(page.getByRole('button', { name: 'Cancel placement' })).toBeVisible()
  for (let i = 0; i < stamps; i++) {
    await clickModel(page, 0.45 + i * 0.1, 0.5)
    await expect(page.getByRole('button', { name: `Done placing (${i + 1})` })).toBeVisible()
  }
  await page.keyboard.press('Escape')
}

/** How many stickers there are (the dev build's test hook). */
const stickerCount = (page: Page) =>
  page.evaluate(() => (globalThis as unknown as { __spoolmark: { getStickers(): unknown[] } }).__spoolmark.getStickers().length)

async function download(page: Page, button: string | RegExp) {
  const [file] = await Promise.all([
    page.waitForEvent('download'),
    page.getByRole('button', { name: button }).click(),
  ])
  const path = await file.path()
  return { name: file.suggestedFilename(), bytes: new Uint8Array(fs.readFileSync(path)) }
}

test('load, place, edit, undo, export and reopen', async ({ page }) => {
  const errors = watchErrors(page)
  await openApp(page)
  await loadModel(page)
  await placeSticker(page)
  await expect(page.locator('.sticker-list > li')).toHaveCount(1)

  // Edit: switch to Project, then undo back to Wrap.
  const project = page.getByRole('button', { name: 'Project', exact: true })
  const wrap = page.getByRole('button', { name: 'Wrap', exact: true })
  await expect(wrap).toHaveAttribute('aria-pressed', 'true')
  await project.click()
  await expect(project).toHaveAttribute('aria-pressed', 'true')
  await page.getByRole('button', { name: 'Undo', exact: true }).click()
  await expect(wrap).toHaveAttribute('aria-pressed', 'true')

  // 3MF: the model plus at least one sticker part.
  const threeMf = await download(page, /^Download 3MF for/)
  expect(threeMf.name).toMatch(/\.3mf$/)
  const zip = unzipSync(threeMf.bytes)
  const modelFiles = Object.keys(zip).filter((f) => f.endsWith('.model'))
  expect(modelFiles.length).toBeGreaterThan(0)
  const objects = modelFiles.reduce(
    (n, f) => n + (strFromU8(zip[f]!).match(/<object\b/g)?.length ?? 0),
    0,
  )
  expect(objects, '3MF holds the model and the sticker').toBeGreaterThanOrEqual(2)

  // GLB: a binary glTF.
  const glb = await download(page, 'Download full-color GLB')
  expect(glb.name).toMatch(/\.glb$/)
  expect(strFromU8(glb.bytes.slice(0, 4))).toBe('glTF')

  // Save, start again, open the saved project: the sticker comes back.
  const saved = await download(page, 'Save project')
  const project1 = JSON.parse(strFromU8(saved.bytes))
  expect(project1.stickers).toHaveLength(1)
  fs.writeFileSync(test.info().outputPath('saved.spoolmark.json'), saved.bytes)
  await page.reload()
  await expect(page.locator('.sticker-list > li')).toHaveCount(0)
  await page
    .locator('input[type=file][accept^=".json"]')
    .setInputFiles(test.info().outputPath('saved.spoolmark.json'))
  await expect(page.locator('.sticker-list > li')).toHaveCount(1)
  await expect(page.locator('.sidebar-left .meta', { hasText: 'benchy' })).toBeVisible()

  expect(errors).toEqual([])
})

test('stamp, merge, ungroup, duplicate, delete and undo', async ({ page }) => {
  const errors = watchErrors(page)
  await openApp(page)
  await loadModel(page)
  await placeSticker(page, 2)
  expect(await stickerCount(page)).toBe(2)

  // Two stamps: the app offers to merge them into one group.
  await page.getByRole('button', { name: 'Merge into one' }).click()
  await expect(page.locator('.group-bar')).toContainText('Group of 2')
  await page.getByRole('button', { name: 'Ungroup', exact: true }).click()
  await expect(page.locator('.group-bar')).toHaveCount(0)
  expect(await stickerCount(page)).toBe(2)

  await page.getByRole('button', { name: 'Duplicate', exact: true }).click()
  await expect.poll(() => stickerCount(page)).toBe(3)
  await page.getByRole('button', { name: 'Delete sticker' }).click()
  await expect.poll(() => stickerCount(page)).toBe(2)
  await page.getByRole('button', { name: 'Undo', exact: true }).click()
  await expect.poll(() => stickerCount(page)).toBe(3)
  await page.getByRole('button', { name: 'Redo', exact: true }).click()
  await expect.poll(() => stickerCount(page)).toBe(2)
  expect(errors).toEqual([])
})

test('help opens from the keyboard and from a section', async ({ page }) => {
  const errors = watchErrors(page)
  await openApp(page)
  await page.keyboard.press('?')
  await expect(page.getByRole('dialog')).toBeVisible()
  await page.keyboard.press('Escape')
  await expect(page.getByRole('dialog')).toHaveCount(0)

  await loadModel(page)
  await placeSticker(page)
  await page.getByRole('button', { name: 'Help: Height' }).click()
  await expect(page.locator('.help-content h3')).toContainText('Height')
  expect(errors).toEqual([])
})
