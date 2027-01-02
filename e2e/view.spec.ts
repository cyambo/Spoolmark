import { expect, test, type Page } from '@playwright/test'
import fs from 'node:fs'
import { strFromU8, unzipSync } from 'fflate'
import { loadModel, openApp, watchErrors } from './helpers.ts'

/** Save project from the File menu's key, and read the view it holds. */
async function savedView(page: Page) {
  const download = page.waitForEvent('download')
  await page.keyboard.press('ControlOrMeta+s')
  const name = page.getByRole('button', { name: 'Save', exact: true })
  if (await name.isVisible()) await name.click()
  const path = await (await download).path()
  const project = JSON.parse(strFromU8(unzipSync(fs.readFileSync(path))['project.json']!))
  return { path, view: project.view as { rotation: number[] } | undefined }
}

test('a project opens with the view it was saved in', async ({ page }) => {
  const errors = watchErrors(page)
  await openApp(page)
  await loadModel(page)
  // Untouched, there is nothing to keep.
  expect((await savedView(page)).view).toBeUndefined()

  await page.keyboard.press('Numpad1')
  await page.waitForTimeout(900)
  const front = await savedView(page)
  expect(front.view?.rotation).toBeDefined()

  await page.keyboard.press('Numpad3')
  await page.waitForTimeout(900)
  expect((await savedView(page)).view).not.toEqual(front.view)

  await page.locator('input[type=file][accept*=".spoolmark"]').first().setInputFiles(front.path)
  await page.waitForTimeout(1500)
  expect((await savedView(page)).view).toEqual(front.view)
  expect(errors).toEqual([])
})
