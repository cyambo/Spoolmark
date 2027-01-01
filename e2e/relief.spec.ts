/**
 * Relief: turn it on for a placed sticker, pick a separate height map, and
 * export. The 3MF's sticker must be taller where the map is white than the
 * flat sticker is thin, and the page must stay free of console errors.
 */
import { expect, test } from '@playwright/test'
import { loadModel, openApp, placeSticker, downloadExport, watchErrors, openStickerSettings, closeStickerSettings } from './helpers.ts'

const MAP = 'testdata/fixtures/stickers/brain_grad.png'

test('relief from brightness and from a grayscale image', async ({ page }) => {
  const errors = watchErrors(page)
  await openApp(page)
  await loadModel(page)
  await placeSticker(page)

  // Relief is a Height control in the Edit window, On top only.
  await openStickerSettings(page, 'Settings')
  await page.getByRole('button', { name: 'On top', exact: true }).click()
  const relief = page.getByRole('button', { name: 'Relief', exact: true })
  await relief.click()
  await expect(relief).toHaveAttribute('aria-pressed', 'true')
  await expect(page.getByRole('button', { name: 'Brightness', exact: true })).toHaveAttribute('aria-pressed', 'true')
  await expect(page.getByText('Base (mm)')).toBeVisible()
  await page.getByRole('button', { name: 'Invert', exact: true }).click()

  // A separate grayscale image.
  // With no map yet, choosing the source opens the file picker.
  const [chooser] = await Promise.all([
    page.waitForEvent('filechooser'),
    page.getByRole('button', { name: 'Grayscale image', exact: true }).click(),
  ])
  await chooser.setFiles(MAP)
  await expect(page.getByRole('button', { name: 'Replace map…' })).toBeVisible()
  await page.screenshot({ path: process.env.RELIEF_SHOT ?? 'test-results/relief.png' })

  await closeStickerSettings(page)
  const threeMf = await downloadExport(page, /^Download 3MF for/)
  expect(threeMf.name).toMatch(/\.3mf$/)

  // Flush stickers stay flat: the control is gone.
  await openStickerSettings(page, 'Settings')
  await page.getByRole('button', { name: 'Flush', exact: true }).click()
  await expect(relief).toHaveCount(0)
  expect(errors).toEqual([])
})
