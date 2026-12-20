/**
 * Files other tools read and write: the project format's sample files open in
 * the app as their expected.json says (docs/project-format-samples/), and My
 * filaments moves spools in and out as filament library and OpenPrintTag
 * files (docs/filament-library.md).
 */
import { expect, test, type Page } from '@playwright/test'
import { zipSync } from 'fflate'
import fs from 'node:fs'
import path from 'node:path'
import { openApp, watchErrors } from './helpers.ts'

const SAMPLES = 'docs/project-format-samples'

/** A sample folder zipped as a `.spoolmark` file, and what it should open as. */
function sample(name: string) {
  const dir = path.join(SAMPLES, name)
  const files: Record<string, Uint8Array> = {}
  const walk = (sub: string) => {
    for (const entry of fs.readdirSync(path.join(dir, sub), { withFileTypes: true })) {
      const rel = sub ? `${sub}/${entry.name}` : entry.name
      if (entry.isDirectory()) walk(rel)
      else if (rel !== 'expected.json') files[rel] = new Uint8Array(fs.readFileSync(path.join(dir, rel)))
    }
  }
  walk('')
  const expected = JSON.parse(fs.readFileSync(path.join(dir, 'expected.json'), 'utf8')) as {
    opens: boolean
    error?: string
    project?: { stickers: unknown[]; modelFile?: unknown }
  }
  return { file: { name: `${name}.spoolmark`, mimeType: 'application/vnd.spoolmark+zip', buffer: Buffer.from(zipSync(files)) }, expected }
}

/** The ids of the stickers the app holds now. */
const stickerIds = (page: Page) =>
  page.evaluate(() =>
    (globalThis as unknown as { __spoolmark: { getStickers(): { id: string }[] } }).__spoolmark
      .getStickers()
      .map((s) => s.id),
  )

test('the project format samples open as expected', async ({ page }) => {
  const errors = watchErrors(page)
  await openApp(page)
  const input = page.locator('.sidebar-left input[type=file][accept^=".spoolmark"]')
  const status = page.locator('p.status')
  // A sample's filaments may be ones the next sample would drop: don't keep them.
  const saveDialog = page.getByRole('dialog', { name: 'Save your filaments first?' })
  const skipSave = async () => {
    if (await saveDialog.isVisible()) await saveDialog.getByRole('button', { name: "Don't save" }).click()
  }
  const names = fs.readdirSync(SAMPLES, { withFileTypes: true }).filter((d) => d.isDirectory()).map((d) => d.name)
  expect(names.length).toBeGreaterThanOrEqual(10)
  for (const name of names) {
    const { file, expected } = sample(name)
    await input.setInputFiles(file)
    if (!expected.opens) {
      await expect
        .poll(async () => (await skipSave(), status.textContent()), { message: name })
        .toContain(expected.error!)
      continue
    }
    const ids = expected.project!.stickers.map((s) => (s as { id: string }).id)
    await expect.poll(async () => (await skipSave(), stickerIds(page)), { message: name }).toEqual(ids)
    await expect(status, name).toContainText(
      `${expected.project!.modelFile ? 'Loaded project' : 'Loaded project (re-upload model)'} · ${ids.length} sticker`,
    )
  }
  expect(errors).toEqual([])
})

test('My filaments exports and imports library and OpenPrintTag files', async ({ page }) => {
  const errors = watchErrors(page)
  await openApp(page)
  page.on('dialog', (d) => void d.accept())
  const panel = page.locator('[data-panel="filaments"]')
  const status = page.locator('p.status')
  await panel.getByRole('button', { name: 'My filaments (0)…' }).click()
  await panel.getByRole('button', { name: 'Save all' }).click()
  const list = panel.locator('.my-filament-list')
  await expect(list.locator('li')).toHaveCount(3)

  // Export…: the filament library file, with every spool.
  const [exported] = await Promise.all([page.waitForEvent('download'), panel.getByRole('button', { name: 'Export…' }).click()])
  expect(exported.suggestedFilename()).toBe('my-filaments.json')
  const library = JSON.parse(fs.readFileSync(await exported.path(), 'utf8')) as {
    format: string
    version: string
    filaments: { name: string; color: string }[]
  }
  expect(library.format).toBe('spoolmark-filaments')
  expect(library.version).toBe('1.0')
  expect(library.filaments.map((f) => f.name)).toEqual(['White', 'Black', 'Red'])

  // ⤓: one spool as an OpenPrintTag file, 312 bytes of NFC-V tag memory.
  const [tag] = await Promise.all([
    page.waitForEvent('download'),
    panel.getByRole('button', { name: 'Export Black as an OpenPrintTag file' }).click(),
  ])
  expect(tag.suggestedFilename()).toBe('Black.openprinttag.bin')
  const tagBytes = fs.readFileSync(await tag.path())
  expect(tagBytes.length).toBe(312)
  expect(tagBytes[0]).toBe(0xe1)

  // Remove Black, then Import… the tag brings it back.
  await panel.getByRole('button', { name: 'Remove Black from My filaments' }).click()
  await expect(list.locator('li')).toHaveCount(2)
  const importInput = panel.getByLabel('Import filaments')
  await importInput.setInputFiles({ name: 'Black.openprinttag.bin', mimeType: 'application/octet-stream', buffer: tagBytes })
  await expect(status).toContainText('Imported Black from an OpenPrintTag file into My filaments')
  await expect(list.locator('li')).toHaveCount(3)

  // A tag from the OpenPrintTag specification's tests, and a library file with a new spool.
  await importInput.setInputFiles('public/fixtures/openprinttag/spec-test-01.bin')
  await expect(status).toContainText('Imported PLA Prusa Galaxy Black from an OpenPrintTag file')
  await expect(list).toContainText('PLA Prusa Galaxy Black')
  await expect(list).toContainText('Prusament')
  const extra = { ...library, filaments: [{ name: 'Jayo Ivory', color: '#F2EAD3', td: 4.1, material: 'PLA' }] }
  await importInput.setInputFiles({
    name: 'more.json',
    mimeType: 'application/json',
    buffer: Buffer.from(JSON.stringify(extra)),
  })
  await expect(status).toContainText('Imported 1 filament into My filaments')
  await expect(list.locator('li')).toHaveCount(5)

  // Anything else says why it can't be read.
  await importInput.setInputFiles({ name: 'notes.txt', mimeType: 'text/plain', buffer: Buffer.from('hello') })
  await expect(status).toContainText('notes.txt: Not an OpenPrintTag file')

  expect(errors).toEqual([])
})
