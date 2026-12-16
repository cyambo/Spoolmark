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
  // Skip the first-visit notices and the tour.
  await page.addInitScript(() => {
    for (const key of ['spoolmark.alphaNoticeSeen', 'spoolmark.mobileNoticeSeen', 'spoolmark.tourSeen']) {
      localStorage.setItem(key, '1')
    }
  })
  await page.goto('/')
  // The keyboard shortcuts are live once the app has drawn.
  await expect(page.getByRole('button', { name: 'Upload STL / OBJ / 3MF' })).toBeVisible()
}

async function loadModel(page: Page) {
  await page.locator('input[type=file][accept^=".stl"]').setInputFiles(BENCHY)
  await expect(page.locator('.sidebar-left .meta', { hasText: 'benchy' })).toBeVisible()
  await expect(page.getByRole('button', { name: 'Add sticker image' })).toBeEnabled()
}

/** Pick an image and click the middle of the model with it. */
async function placeSticker(page: Page) {
  await page.locator('input[type=file][accept^="image/png"]').setInputFiles(CHECKER)
  // Choose colours shows the image at a few Mix colors settings first.
  await page.getByRole('button', { name: 'Place sticker' }).click()
  await expect(page.getByRole('button', { name: 'Cancel placement' })).toBeVisible()
  const canvas = page.locator('canvas').first()
  const box = (await canvas.boundingBox())!
  const x = box.x + box.width / 2
  const y = box.y + box.height / 2
  // Hover first: placement follows the hover point, as with a real mouse.
  await page.mouse.move(x - 10, y)
  await page.mouse.move(x, y)
  await page.mouse.click(x, y)
  await expect(page.getByRole('button', { name: /Done placing \(1\)/ })).toBeVisible()
  await page.keyboard.press('Escape')
  await expect(page.locator('.sticker-list > li')).toHaveCount(1)
}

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
  expect(saved.name).toMatch(/\.spoolmark$/)
  const savedZip = unzipSync(saved.bytes)
  const project1 = JSON.parse(strFromU8(savedZip['project.json']!))
  expect(project1.stickers).toHaveLength(1)
  expect(Object.keys(savedZip).some((f) => f.startsWith('model/'))).toBe(true)
  fs.writeFileSync(test.info().outputPath('saved.spoolmark'), saved.bytes)
  // Autosave: a reload brings the session back.
  await expect(page.getByText('Saved in this browser')).toBeVisible()
  await page.reload()
  await expect(page.locator('.sticker-list > li')).toHaveCount(1)
  await expect(page.locator('p.status')).toContainText('Restored your last session')
  await expect(page.getByText(/Welcome back: reopened/)).toBeVisible()
  await page.getByRole('button', { name: 'Got it' }).click()
  await expect(page.getByText(/Welcome back: reopened/)).toHaveCount(0)
  // Without the autosave, the saved file opens it.
  await page.evaluate(
    () =>
      new Promise((resolve) => {
        // Runs in the page; e2e is type-checked without the DOM library.
        type Req = { onsuccess: unknown; onerror: unknown; onblocked: unknown }
        const idb = (globalThis as unknown as { indexedDB: { deleteDatabase(name: string): Req } }).indexedDB
        const req = idb.deleteDatabase('spoolmark')
        req.onsuccess = req.onerror = req.onblocked = () => resolve(null)
      }),
  )
  await page.reload()
  await expect(page.getByRole('button', { name: 'Upload STL / OBJ / 3MF' })).toBeVisible()
  await expect(page.locator('.sticker-list > li')).toHaveCount(0)
  await page
    .locator('input[type=file][accept^=".spoolmark"]')
    .setInputFiles(test.info().outputPath('saved.spoolmark'))
  await expect(page.locator('.sticker-list > li')).toHaveCount(1)
  await expect(page.locator('.sidebar-left .meta', { hasText: 'benchy' })).toBeVisible()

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

test('new project asks first, then clears the model and stickers', async ({ page }) => {
  const errors = watchErrors(page)
  await openApp(page)
  await loadModel(page)
  await placeSticker(page)
  await expect(page.locator('.sticker-list > li')).toHaveCount(1)
  await page.getByRole('button', { name: 'New project' }).click()
  const dialog = page.getByRole('dialog', { name: 'Start a new project?' })
  await expect(dialog).toBeVisible()
  await dialog.getByRole('button', { name: 'Cancel' }).click()
  await expect(page.locator('.sticker-list > li')).toHaveCount(1)
  await page.getByRole('button', { name: 'New project' }).click()
  await dialog.getByRole('button', { name: 'New project' }).click()
  await expect(page.locator('.sticker-list > li')).toHaveCount(0)
  await expect(page.locator('.sidebar-left .meta', { hasText: 'benchy' })).toHaveCount(0)
  await expect(page.getByRole('button', { name: 'New project' })).toBeDisabled()
  expect(errors).toEqual([])
})
