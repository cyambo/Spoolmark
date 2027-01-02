import { expect, test, type Page } from '@playwright/test'
import { CHECKER, loadModel, openApp, watchErrors } from './helpers.ts'

const addImage = (page: Page) =>
  page.locator('.menubar ~ input[type=file][accept^="image/png"], .menubar input[type=file][accept^="image/png"]').setInputFiles(CHECKER)

/** openApp skips the question; these specs want it. */
async function openUnanswered(page: Page) {
  await openApp(page)
  await page.evaluate(() => localStorage.removeItem('spoolmark.filamentQuestionSeen'))
  await page.addInitScript(() => localStorage.removeItem('spoolmark.filamentQuestionSeen'))
  await page.reload()
  await loadModel(page)
}

const question = (page: Page) => page.getByRole('dialog', { name: 'What’s loaded in your printer?' })
const pick = (page: Page) => page.getByRole('dialog', { name: 'Choose colors' })

test('the first image asks what is loaded, and loading a common set shows its colors', async ({ page }) => {
  const errors = watchErrors(page)
  await openUnanswered(page)
  await addImage(page)
  await expect(question(page)).toBeVisible()
  if (process.env.SHOT_Q) await page.screenshot({ path: process.env.SHOT_Q })
  await question(page).getByRole('button', { name: 'White, cyan, magenta, yellow, black' }).click()
  await expect(pick(page).getByLabel('Loaded filaments')).toContainText('Cyan')
  await expect(pick(page).getByText('Example colors')).toBeHidden()
  expect(errors).toEqual([])
})

test('Pick my spools removes the starter ones and shows the colors when done', async ({ page }) => {
  await openUnanswered(page)
  await addImage(page)
  await question(page).getByRole('button', { name: 'Pick my spools' }).click()
  await question(page).getByRole('button', { name: 'Remove Red' }).click()
  await expect(question(page).getByRole('button', { name: 'Remove White' })).toBeDisabled()
  await question(page).getByRole('button', { name: 'Show my colors' }).click()
  await expect(pick(page)).toBeVisible()
})

test('Just show me marks example colors, and out-of-reach ones get a filament to add', async ({ page }) => {
  const errors = watchErrors(page)
  await openUnanswered(page)
  await addImage(page)
  await question(page).getByRole('button', { name: 'Just show me' }).click()
  await expect(pick(page).getByText('Example colors')).toBeVisible()
  const suggestions = pick(page).getByTestId('color-suggestions')
  const add = suggestions.getByRole('button', { name: /^Add / }).first()
  const name = (await add.getAttribute('aria-label'))!.slice(4)
  if (process.env.SHOT) await page.screenshot({ path: process.env.SHOT })
  await add.click()
  await expect(pick(page).getByLabel('Loaded filaments')).toContainText(name)
  expect(errors).toEqual([])
})
