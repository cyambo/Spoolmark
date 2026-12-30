import { expect, test } from '@playwright/test'
import { menuCommand, openApp, watchErrors } from './helpers.ts'

test('the My filaments window edits spools and asks before the project changes', async ({ page }) => {
  const errors = watchErrors(page)
  await openApp(page)
  await menuCommand(page, 'Filaments', 'My filaments…')
  const manager = page.getByRole('main').filter({ has: page.getByRole('heading', { name: 'My filaments' }) })

  // Add two spools by hand; neither joins the project.
  for (const [name, td] of [['Jayo Ivory', '3'], ['Galaxy', '']]) {
    await manager.getByLabel('New name').fill(name!)
    await manager.getByLabel('New TD').fill(td!)
    await manager.getByRole('button', { name: 'Save', exact: true }).click()
  }
  await expect(manager.locator('tbody tr')).toHaveCount(2)
  await expect(page.getByLabel('Filament name')).toHaveCount(3)

  await manager.getByLabel('Show', { exact: true }).selectOption('no-td')
  await expect(manager.locator('tbody tr')).toHaveCount(1)
  await manager.getByLabel('Show', { exact: true }).selectOption('all')

  // Both into the project at once.
  await manager.getByLabel('Select all shown').check()
  await manager.getByRole('button', { name: 'Add to project' }).click()
  await expect(page.getByLabel('Filament name')).toHaveCount(5)

  // Editing a spool the project uses asks first; keeping leaves the project alone.
  const ask = page.getByRole('dialog', { name: 'Update this project too?' })
  const name = manager.getByLabel('Name of Jayo Ivory')
  await name.fill('Jayo Cream')
  await name.press('Enter')
  await expect(ask).toContainText('Jayo Ivory')
  await ask.getByRole('button', { name: 'Keep the project as it is' }).click()
  await expect(page.getByLabel('Filament name').nth(3)).toHaveValue('Jayo Ivory')

  const galaxy = manager.getByLabel('TD of Galaxy')
  await galaxy.fill('7')
  await galaxy.press('Enter')
  await ask.getByRole('button', { name: 'Update project' }).click()
  await expect(page.locator('.filament-list > li').nth(4).locator('.td-input')).toHaveValue('7')

  await page.screenshot({ path: test.info().outputPath('manager.png') })
  await page.keyboard.press('Escape')
  await expect(manager).toHaveCount(0)
  expect(errors).toEqual([])
})

test('the Filaments menu and the panel open the filament windows', async ({ page }) => {
  const errors = watchErrors(page)
  await openApp(page)
  const rows = page.locator('.filament-list li')
  await page.locator('[data-panel="filaments"]').getByRole('button', { name: 'Add filament…' }).click()
  const add = page.getByRole('dialog', { name: 'Add filament', exact: true })
  await add.getByLabel('Name').fill('Teal')
  await add.getByRole('button', { name: 'Add', exact: true }).click()
  await expect(rows).toHaveCount(4)
  await add.getByRole('button', { name: 'Done' }).click()
  await expect(add).toHaveCount(0)

  for (const [item, title] of [
    ['Add filament…', 'Add filament'],
    ['Suggest filaments…', 'Suggest filaments'],
    ['Browse FilamentColors…', 'Browse FilamentColors'],
  ]) {
    await menuCommand(page, 'Filaments', item!)
    const dialog = page.getByRole('dialog', { name: title, exact: true })
    await expect(dialog).toBeVisible()
    if (item === 'Browse FilamentColors…') await expect(dialog.getByLabel('Search brand or color')).toBeEnabled()
    await page.screenshot({ path: test.info().outputPath(`${title}.png`) })
    await page.keyboard.press('Escape')
    await expect(dialog).toHaveCount(0)
  }
  // My filaments… is the table over the view, not a window.
  await menuCommand(page, 'Filaments', 'My filaments…')
  await expect(page.getByRole('heading', { name: 'My filaments' })).toBeVisible()
  await page.keyboard.press('Escape')
  await expect(page.getByRole('heading', { name: 'My filaments' })).toHaveCount(0)
  expect(errors).toEqual([])
})
