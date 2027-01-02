import { expect, test } from '@playwright/test'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { unzipSync } from 'fflate'
import { clickModel, downloadExport, loadModel, openApp, placeSticker, topView, watchErrors } from './helpers.ts'

test('measures between two clicks, cuts the view at a layer and counts color changes', async ({ page }) => {
  const errors = watchErrors(page)
  await openApp(page)
  await loadModel(page)
  // From above, where both points are sure to be on the boat.
  await topView(page)
  await page.keyboard.press('u')
  await clickModel(page, 0.45, 0.5)
  await clickModel(page, 0.55, 0.5)
  if (process.env.SHOT_M) await page.screenshot({ path: process.env.SHOT_M })
  await expect(page.locator('.measure-label')).toContainText(/\d+\.\d mm \(X/)
  await page.keyboard.press('Escape')
  await expect(page.locator('.measure-label')).toHaveCount(0)

  await page.keyboard.press('v')
  const slider = page.getByRole('slider', { name: 'Layer' })
  const top = Number(await slider.inputValue())
  expect(top).toBeGreaterThan(100)
  await slider.fill('40')
  await expect(page.locator('.layer-slider')).toContainText(`Layer 40 of ${top} · 8.00 mm`)
  if (process.env.SHOT) await page.screenshot({ path: process.env.SHOT })
  await slider.blur()
  await page.keyboard.press('v')
  await expect(slider).toHaveCount(0)

  await topView(page)
  await placeSticker(page, 1)
  await expect(page.getByTestId('change-count')).toContainText(/color change/i)
  expect(errors).toEqual([])
})

test('opens a PLY model and downloads STL parts', async ({ page }) => {
  const errors = watchErrors(page)
  await openApp(page)
  // A tetrahedron, 20 mm on its edges from the origin.
  const ply = [
    'ply', 'format ascii 1.0', 'element vertex 4', 'property float x', 'property float y', 'property float z',
    'element face 4', 'property list uchar int vertex_indices', 'end_header',
    '0 0 0', '20 0 0', '0 20 0', '0 0 20',
    '3 0 2 1', '3 0 1 3', '3 0 3 2', '3 1 2 3', '',
  ].join('\n')
  const file = path.join(fs.mkdtempSync(path.join(os.tmpdir(), 'spoolmark-ply-')), 'tetra.ply')
  fs.writeFileSync(file, ply)
  await loadModel(page, file)
  const zip = await downloadExport(page, 'Download STL parts')
  expect(zip.name).toBe('tetra-stickers-stl.zip')
  expect(Object.keys(unzipSync(zip.bytes))).toEqual(['1_White.stl'])
  expect(errors).toEqual([])
})
