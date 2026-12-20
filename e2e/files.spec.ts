/**
 * Files other tools write: the project format's sample files open in the app
 * as their expected.json says (docs/project-format-samples/).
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
