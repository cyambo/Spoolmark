import { expect, test } from '@playwright/test'
import { clickModel, loadModel, openApp, watchErrors } from './helpers.ts'

test('adds a QR code and a pattern, warns about small squares and paints an area', async ({ page }) => {
  const errors = watchErrors(page)
  await openApp(page)
  await loadModel(page)

  await page.keyboard.press('q')
  await page.getByLabel('Link or text').fill('https://spoolmark.com')
  await expect(page.getByAltText('QR code preview')).toBeVisible()
  await page.getByRole('dialog').getByRole('button', { name: 'Add', exact: true }).click()
  await clickModel(page)
  await page.keyboard.press('Escape')
  await page.keyboard.press('e')
  await expect(page.getByRole('button', { name: 'Update QR code' })).toBeVisible()
  // Too small for the nozzle: the panel says so.
  const width = page.getByRole('spinbutton', { name: /^W/ }).first()
  await width.fill('8')
  await width.press('Enter')
  await expect(page.getByText(/squares are .* under two/).first()).toBeVisible()
  await page.getByRole('button', { name: 'Done', exact: true }).click()

  await page.keyboard.press('x')
  await page.getByRole('dialog').getByRole('button', { name: 'Add', exact: true }).click()
  await clickModel(page)
  await page.keyboard.press('Escape')

  // A resized pattern is drawn again, so its tile keeps its size.
  const pattern = () =>
    page.evaluate(() => {
      const api = (globalThis as unknown as { __spoolmark: { getStickers(): { imageDataUrl: string }[] } }).__spoolmark
      return api.getStickers()[1]!.imageDataUrl
    })
  const drawn = await pattern()
  await page.keyboard.press(']')
  await expect.poll(pattern).not.toBe(drawn)

  await page.keyboard.press('d')
  await expect(page.getByText('Nothing painted: the whole sticker prints.')).toBeVisible()
  await clickModel(page)
  await expect(page.getByRole('button', { name: 'Clear area' })).toBeEnabled()
  await page.keyboard.press('Escape')
  await expect(page.getByText('Nothing painted')).toHaveCount(0)
  expect(errors).toEqual([])
})
