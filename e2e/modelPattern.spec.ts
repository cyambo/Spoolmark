import { expect, test } from '@playwright/test'
import { strFromU8, unzipSync } from 'fflate'
import { downloadExport, loadModel, menuCommand, openApp, watchErrors } from './helpers.ts'

test('a pattern covers the whole model and exports as painted triangles', async ({ page }) => {
  const errors = watchErrors(page)
  await openApp(page)
  await loadModel(page)
  await page.getByRole('button', { name: 'Paint model…' }).click()
  await page.getByRole('combobox', { name: 'Pattern' }).selectOption('camo')
  await page.getByRole('button', { name: 'Cover model' }).click()
  await page.waitForTimeout(2000)
  if (process.env.SHOT) await page.screenshot({ path: process.env.SHOT })
  await page.getByRole('button', { name: 'Done', exact: true }).click()

  const { bytes } = await downloadExport(page, /^Download 3MF for/)
  const xml = Object.entries(unzipSync(bytes))
    .filter(([name]) => name.endsWith('.model'))
    .map(([, data]) => strFromU8(data))
    .join('')
  const all = xml.match(/<triangle /g)!.length
  const painted = xml.match(/paint_color="|mmu_segmentation="/g)?.length ?? 0
  expect(painted).toBeGreaterThan(all * 0.1)
  expect(painted).toBeLessThan(all * 0.8)

  // One undo step takes it away again.
  await menuCommand(page, 'Edit', 'Undo')
  const plain = await downloadExport(page, /^Download 3MF for/)
  expect(Object.values(unzipSync(plain.bytes)).some((d) => /paint_color="/.test(strFromU8(d)))).toBe(false)
  expect(errors).toEqual([])
})
