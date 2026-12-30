import { expect, test } from '@playwright/test'
import { CHECKER, loadModel, menuCommand, openApp, placeSticker, watchErrors, openStickerSettings, closeStickerSettings } from './helpers.ts'

test('the far-colors note in Choose colors suggests a spool for the new image', async ({ page }) => {
  const errors = watchErrors(page)
  await page.addInitScript(() => {
    localStorage.setItem(
      'spoolmark-my-filaments',
      JSON.stringify([
        { id: 'y', name: 'Yellow', color: '#F5D000', source: 'manual' },
        { id: 'k', name: 'Jet Black', color: '#101010', source: 'manual' },
      ]),
    )
  })
  await openApp(page)
  await loadModel(page)
  await page.locator('.menubar ~ input[type=file][accept^="image/png"], .menubar input[type=file][accept^="image/png"]').setInputFiles(CHECKER)
  const pick = page.getByRole('dialog', { name: 'Choose colors' })
  const note = pick.getByTestId('far-colors')
  const open = note.getByRole('button', { name: 'Suggest My Filaments…' })
  const dialog = page.getByRole('dialog', { name: 'Suggest My Filaments' })
  // Escape closes the suggestions only.
  await open.click()
  await page.keyboard.press('Escape')
  await expect(dialog).toBeHidden()
  await expect(pick).toBeVisible()
  await open.click()
  await expect(dialog.locator('.suggest-set')).toContainText('Yellow')
  if (process.env.SHOT) await page.screenshot({ path: process.env.SHOT })
  await dialog.getByRole('button', { name: 'Use these filaments' }).click()
  await expect(pick).toBeVisible()
  await expect(note).toBeHidden()
  expect(errors).toEqual([])
})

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
  // The same note in the sticker's Color window opens it too.
  await openStickerSettings(page, 'Color')
  await page.getByTestId('far-colors').getByRole('button', { name: 'Suggest My Filaments…' }).click()
  await page.getByRole('dialog', { name: 'Suggest My Filaments' }).getByRole('button', { name: 'Cancel' }).click()
  await closeStickerSettings(page)
  // Set up: the loaded spools are now the user's, so Black can be suggested.
  await page.getByRole('button', { name: 'These are my filaments' }).click()
  await menuCommand(page, 'Filaments', 'Suggest My Filaments…')
  const dialog = page.getByRole('dialog', { name: 'Suggest My Filaments' })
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
