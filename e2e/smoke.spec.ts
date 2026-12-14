/**
 * The main path through the app, the way a person uses it: load a model, put a
 * sticker on it, change it, undo, export 3MF and GLB, save the project and
 * open it again. Fails on any console error along the way.
 */
import { expect, test } from '@playwright/test'
import { unzipSync, strFromU8 } from 'fflate'
import fs from 'node:fs'
import { download, loadModel, openApp, placeSticker, stickerCount, watchErrors } from './helpers.ts'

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
