import { expect, test } from '@playwright/test'
import { openApp, watchErrors } from './helpers.ts'

test('the My filaments window edits spools and asks before the project changes', async ({ page }) => {
  const errors = watchErrors(page)
  await openApp(page)
  await page.getByRole('button', { name: 'Manage My filaments…' }).click()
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
