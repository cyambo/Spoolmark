import { expect, test, type Page } from '@playwright/test'
import { loadModel, openApp, watchErrors } from './helpers.ts'

const openRecent = async (page: Page) => {
  await page.getByRole('menuitem', { name: 'File', exact: true }).click()
  await page.getByRole('menuitem', { name: 'Open recent' }).click()
  return page.getByRole('menu', { name: 'Open recent' })
}

test('a saved project is listed under Open recent and reopens', async ({ page }) => {
  const errors = watchErrors(page)
  await openApp(page)
  await expect((await openRecent(page)).getByText('No recent projects yet')).toBeVisible()
  await page.keyboard.press('Escape')
  await page.keyboard.press('Escape')

  await loadModel(page)
  const download = page.waitForEvent('download')
  await page.keyboard.press('Control+s')
  await download

  // A fresh page without the autosave's model: only the recent copy has it.
  await page.getByRole('menuitem', { name: 'File', exact: true }).click()
  await page.getByRole('menuitem', { name: 'New project…' }).click()
  const confirm = page.getByRole('dialog').getByRole('button', { name: /new project|start/i })
  if (await confirm.count()) await confirm.first().click()
  await expect(page.locator('.sidebar-left .meta', { hasText: 'benchy' })).toHaveCount(0)

  await page.reload()
  const menu = await openRecent(page)
  await menu.getByRole('menuitem', { name: /benchy-stickers\.spoolmark/ }).click()
  await expect(page.locator('.sidebar-left .meta', { hasText: 'benchy' })).toBeVisible()

  await (await openRecent(page)).getByRole('menuitem', { name: 'Clear recent projects' }).click()
  await expect((await openRecent(page)).getByText('No recent projects yet')).toBeVisible()
  expect(errors).toEqual([])
})
