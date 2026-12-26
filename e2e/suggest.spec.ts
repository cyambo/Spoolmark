import { expect, test } from '@playwright/test'
import { loadModel, openApp, placeSticker, watchErrors } from './helpers.ts'

test('suggests filaments from My filaments and loads them', async ({ page }) => {
  const errors = watchErrors(page)
  await page.addInitScript(() => {
    const spool = (name: string, color: string) => ({ id: name, name, color, source: 'manual' })
    localStorage.setItem(
      'spoolmark-my-filaments',
      JSON.stringify([
        spool('Cyan', '#00A0D0'),
        spool('Magenta', '#D0207A'),
        spool('Yellow', '#F5D000'),
        spool('Blue', '#1040C0'),
        spool('Green', '#10A030'),
      ]),
    )
  })
  await openApp(page)
  await loadModel(page)
  await placeSticker(page)
  // Set up: the loaded spools are now the user's, so Black can be suggested.
  await page.getByRole('button', { name: 'These are my filaments' }).click()
  await page.getByRole('button', { name: 'Suggest filaments…' }).click()
  const dialog = page.getByRole('dialog', { name: 'Suggest filaments' })
  await dialog.getByLabel('Filaments to load').selectOption('4')
  const use = dialog.getByRole('button', { name: 'Use these filaments' })
  await expect(use).toBeEnabled()
  if (process.env.SHOT) await page.screenshot({ path: process.env.SHOT })
  const names = await dialog.locator('.suggest-set li span[title]').allTextContents()
  // The checkered sticker is yellow and black: the loaded Black stays, Yellow comes in.
  expect(names).toEqual(expect.arrayContaining(['Black', 'Yellow']))
  await use.click()
  // The dropped starter Red is not offered for saving, so they load at once.
  await expect(page.locator('.filament-list li')).toHaveCount(names.length)
  expect(errors).toEqual([])
})
