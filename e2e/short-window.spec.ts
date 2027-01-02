import { expect, test } from '@playwright/test'
import { loadModel, openApp, openStickerSettings, placeSticker, watchErrors } from './helpers.ts'

test.use({ viewport: { width: 1366, height: 650 } })

test('on a laptop screen the sticker bar leaves the model room', async ({ page }) => {
  const errors = watchErrors(page)
  await openApp(page)
  await loadModel(page)
  await placeSticker(page)
  const bar = page.locator('.sticker-bar')
  await expect(bar).toBeVisible()
  // Two lines: the rotation and the position share the second.
  expect((await bar.boundingBox())!.height).toBeLessThan(80)
  const color = await openStickerSettings(page, 'Color')
  await expect(bar).toBeHidden()
  await color.getByRole('button', { name: 'Done' }).click()
  await expect(bar).toBeVisible()
  expect(errors).toEqual([])
})
