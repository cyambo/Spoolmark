import { expect, test } from '@playwright/test'
import { clickModel, loadModel, openApp, watchErrors } from './helpers.ts'

// The icon files are gathered by Vite at build time, which no unit test sees.
test('Add icon places a Phosphor icon as a sticker', async ({ page }) => {
  const errors = watchErrors(page)
  await openApp(page)
  await loadModel(page)
  await page.getByRole('button', { name: 'Add icon…' }).click()
  await page.getByRole('searchbox', { name: 'Search icons' }).fill('heart')
  await page.getByRole('button', { name: 'heart', exact: true }).click()
  await page.getByRole('button', { name: 'Place sticker' }).click()
  await expect(page.getByRole('button', { name: 'Cancel placement' })).toBeVisible()
  await clickModel(page)
  await expect(page.getByRole('button', { name: 'Done placing (1)' })).toBeVisible()
  await page.keyboard.press('Escape')

  // One color, so the Color editor can print it in any other filament.
  await page.keyboard.press('o')
  await expect(page.getByText('Sticker color:')).toBeVisible()
  await page.getByRole('button', { name: 'Change color…' }).click()
  await page.getByRole('button', { name: 'Red', exact: true }).click()
  await expect(page.getByText('Sticker color: Red')).toBeVisible()
  expect(errors).toEqual([])
})
