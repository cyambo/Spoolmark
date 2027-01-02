import { expect, test } from '@playwright/test'
import { loadModel, menuCommand, openApp, placeSticker, watchErrors } from './helpers.ts'

test('a copied link opens the project, without a model too big for it', async ({ page, context }) => {
  const errors = watchErrors(page)
  await context.grantPermissions(['clipboard-read', 'clipboard-write'])
  await openApp(page)
  await loadModel(page)
  await placeSticker(page)
  await menuCommand(page, 'File', 'Copy share link')
  await expect(page.getByText(/Link copied \(\d+ KB\).*model is too big/).first()).toBeVisible()
  const url = await page.evaluate(() =>
    (globalThis as unknown as { navigator: { clipboard: { readText(): Promise<string> } } }).navigator.clipboard.readText(),
  )
  expect(url).toContain('#project=')

  // Opened over the work that is there, it asks first.
  await page.evaluate((hash) => {
    ;(globalThis as unknown as { location: { hash: string } }).location.hash = hash
  }, new URL(url).hash)
  await page.getByRole('button', { name: /^Replace/ }).click()
  await expect(page.locator('[data-panel="stickers"]')).toContainText('Sticker 1')
  await expect(page.locator('[data-panel="model"]')).not.toContainText('Size (mm)')
  expect(new URL(page.url()).hash).toBe('')
  // The sticker waits for the model.
  await loadModel(page)
  await expect(page.locator('[data-panel="stickers"]')).toContainText('Sticker 1')
  expect(errors).toEqual([])
})
