/** Bugs found by stress testing the app; one test each. */
import { expect, test } from '@playwright/test'
import { loadModel, openApp, openStickerSettings, placeSticker, watchErrors } from './helpers.ts'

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
