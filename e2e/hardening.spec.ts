/** Bugs found by stress testing the app; one test each. */
import { expect, test } from '@playwright/test'
import { unzipSync, strFromU8 } from 'fflate'
import { clickModel, download, downloadExport, loadModel, menuCommand, openApp, openStickerSettings, placeSticker, updateAllStickers, watchErrors } from './helpers.ts'

test('deleting the sticker while its Settings are open closes them cleanly', async ({ page }) => {
  const errors = watchErrors(page)
  await openApp(page)
  await loadModel(page)
  await placeSticker(page)
  for (const view of ['Settings', 'Color'] as const) {
    await openStickerSettings(page, view)
    await page.keyboard.press('Delete')
    await expect(page.locator('.sticker-view')).toHaveCount(0)
    await page.keyboard.press('Control+z')
  }
  expect(errors).toEqual([])
})

test('a blank image is turned away with a message', async ({ page }) => {
  await openApp(page)
  await loadModel(page)
  const blank = await page.evaluate(() => {
    const canvas = document.createElement('canvas')
    canvas.width = canvas.height = 32
    return canvas.toDataURL('image/png').split(',')[1]!
  })
  await page
    .locator('.menubar input[type=file][accept^="image/png"], .menubar ~ input[type=file][accept^="image/png"]')
    .setInputFiles({ name: 'empty.png', mimeType: 'image/png', buffer: Buffer.from(blank, 'base64') })
  await expect(page.getByRole('alert')).toContainText('empty.png is blank: there is nothing to print')
  await expect(page.getByRole('button', { name: 'Place sticker' })).toHaveCount(0)
})

test('Drop all white leaves an all-white sticker as it was', async ({ page }) => {
  await openApp(page)
  await loadModel(page)
  const white = await page.evaluate(() => {
    const canvas = document.createElement('canvas')
    canvas.width = canvas.height = 32
    const ctx = canvas.getContext('2d')!
    ctx.fillStyle = '#fff'
    ctx.fillRect(0, 0, 32, 32)
    return canvas.toDataURL('image/png').split(',')[1]!
  })
  await page
    .locator('.menubar input[type=file][accept^="image/png"], .menubar ~ input[type=file][accept^="image/png"]')
    .setInputFiles({ name: 'white.png', mimeType: 'image/png', buffer: Buffer.from(white, 'base64') })
  await page.getByRole('button', { name: 'Place sticker' }).click()
  await clickModel(page)
  await page.getByRole('button', { name: /^Done placing/ }).click()
  await openStickerSettings(page, 'Settings')
  await page.getByRole('button', { name: 'Drop all white' }).click()
  await expect(page.getByRole('alert')).toContainText('the image was not changed')
})

function check3mf(bytes: Uint8Array, label: string) {
  const files = unzipSync(bytes)
  const models = Object.entries(files).filter(([n]) => n.endsWith('.model'))
  expect(models.length, label).toBeGreaterThan(0)
  let tris = 0
  for (const [n, b] of models) {
    const xml = strFromU8(b)
    expect(/NaN|Infinity|undefined/.test(xml.replace(/<metadata[^]*?<\/metadata>/g, '')), `${label} ${n} bad number`).toBe(false)
    tris += xml.split('<triangle ').length - 1
  }
  expect(tris, label).toBeGreaterThan(0)
}

// Stickers that print nothing, or far more than the model, must still export.
const ODD: Record<string, { place: number; patch?: Record<string, unknown> }> = {
  'with no stickers': { place: 0 },
  'with every sticker hidden': { place: 2, patch: { hidden: true } },
  'with a sticker off the model': { place: 1, patch: { position: [500, 500, 500] } },
  'with a flush wrap far bigger than the model': {
    place: 1,
    patch: { width: 240, height: 240, mode: 'inset', insetMm: 2, mapping: 'wrap' },
  },
}
for (const [name, c] of Object.entries(ODD)) {
  test(`a 3MF and a GLB export ${name}`, async ({ page }) => {
    const errors = watchErrors(page)
    await openApp(page)
    await loadModel(page)
    if (c.place) await placeSticker(page, c.place, { fallback: [[0.5, 0.55]] })
    if (c.patch) await updateAllStickers(page, c.patch)
    await menuCommand(page, 'File', 'Export')
    const file = await download(page, /Download 3MF/)
    check3mf(file.bytes, name)
    const glb = await downloadExport(page, /full-color GLB/)
    expect(strFromU8(glb.bytes.subarray(0, 4))).toBe('glTF')
    expect(errors).toEqual([])
  })
}
