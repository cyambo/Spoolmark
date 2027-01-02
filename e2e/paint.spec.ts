import { expect, test } from '@playwright/test'
import { unzipSync, strFromU8 } from 'fflate'
import { clickModel, downloadExport, loadModel, openApp, saveProject, watchErrors, topView } from './helpers.ts'

test('fills and brushes color onto the model, undoes it and exports it', async ({ page }) => {
  const errors = watchErrors(page)
  await openApp(page)
  await loadModel(page)
  await topView(page)
  await page.keyboard.press('k')
  await expect(page.getByText('Paint model', { exact: true })).toBeVisible()
  const clear = page.getByRole('button', { name: 'Clear paint' })
  await expect(clear).toBeDisabled()

  await page.getByRole('button', { name: 'Fill', exact: true }).click()
  // Alt+scroll over the model changes how far the fill reaches.
  const angle = page.getByRole('spinbutton', { name: /Edge angle/ })
  await expect(angle).toHaveValue('30')
  const view = (await page.locator('canvas').first().boundingBox())!
  await page.mouse.move(view.x + view.width * 0.7, view.y + view.height * 0.45)
  await page.keyboard.down('Alt')
  await page.mouse.wheel(0, -200)
  await page.keyboard.up('Alt')
  await expect(angle).toHaveValue('36')
  await page.mouse.move(view.x + view.width * 0.7 + 2, view.y + view.height * 0.45)
  await page.screenshot({ path: test.info().outputPath('preview.png') })
  await clickModel(page, 0.7, 0.45)
  await expect(clear).toBeEnabled()
  await page.getByRole('button', { name: 'Brush', exact: true }).click()
  await clickModel(page, 0.4, 0.5)
  await page.screenshot({ path: test.info().outputPath('painted.png') })

  // Each click is one undo step.
  await page.keyboard.press('ControlOrMeta+z')
  await page.keyboard.press('ControlOrMeta+z')
  await expect(clear).toBeDisabled()
  await page.keyboard.press('ControlOrMeta+Shift+z')
  await page.keyboard.press('ControlOrMeta+Shift+z')
  await expect(clear).toBeEnabled()
  await page.keyboard.press('Escape')

  const saved = unzipSync((await saveProject(page)).bytes)
  const project = JSON.parse(strFromU8(saved['project.json']!)) as { paint: Record<string, unknown>[] }
  expect(project.paint.map((d) => Object.keys(d).sort().join())).toEqual([
    'center,filamentId,fillDeg',
    'center,filamentId,radiusMm',
  ])

  const threeMf = unzipSync((await downloadExport(page, /^Download 3MF for/)).bytes)
  const models = Object.entries(threeMf).filter(([name]) => name.endsWith('.model'))
  expect(models.map(([, bytes]) => strFromU8(bytes)).join('')).toMatch(/<triangle [^>]*paint_color="(4|8|0C)"/)
  const glb = await downloadExport(page, /GLB/)
  expect(strFromU8(glb.bytes.subarray(0, 4000))).toContain('COLOR_0')
  expect(errors).toEqual([])
})

test('paint alone counts as work: its panel shows and color changes are counted', async ({ page }) => {
  const errors = watchErrors(page)
  await openApp(page)
  await loadModel(page)
  // The brush is in the right sidebar, so painting brings a hidden one back.
  await page.keyboard.press('2')
  await page.keyboard.press('k')
  await expect(page.getByRole('button', { name: 'Clear paint' })).toBeVisible()
  await clickModel(page, 0.5, 0.5)
  await page.keyboard.press('Escape')
  await expect(page.getByRole('button', { name: 'Show right sidebar' })).toBeVisible()
  await page.keyboard.press('ControlOrMeta+e')
  await expect(page.getByTestId('change-estimate')).toContainText(/About \d+ changes?/)
  expect(errors).toEqual([])
})
