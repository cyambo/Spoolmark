import { expect, test } from '@playwright/test'
import { loadModel, openApp, watchErrors } from './helpers.ts'

test('Choose colors does not preselect a setting that loses the picture', async ({ page }) => {
  const errors = watchErrors(page)
  await openApp(page)
  await loadModel(page)
  // Blue on green: white, black and red can make neither, and any mix of grays flattens both.
  // A script, not a function: these specs are type-checked without the DOM.
  const png = (await page.evaluate(`(() => {
    const c = document.createElement('canvas')
    c.width = c.height = 256
    const x = c.getContext('2d')
    x.fillStyle = '#1fa84a'
    x.fillRect(0, 0, 256, 256)
    x.fillStyle = '#1f4fd8'
    x.beginPath()
    x.arc(128, 128, 70, 0, 7)
    x.fill()
    return c.toDataURL().split(',')[1]
  })()`)) as string
  await page
    .locator('.menubar ~ input[type=file][accept^="image/png"], .menubar input[type=file][accept^="image/png"]')
    .setInputFiles({ name: 'disk.png', mimeType: 'image/png', buffer: Buffer.from(png, 'base64') })
  await expect(page.getByRole('radio', { name: /\b8 mix colors/ })).toContainText('Shapes lost')
  await expect(page.getByRole('radio', { name: /Filaments only/ })).toBeChecked()
  expect(errors).toEqual([])
})
