import { expect, test } from '@playwright/test'
import { loadModel, openApp, saveProject, watchErrors, topView } from './helpers.ts'
import { strFromU8, unzipSync } from 'fflate'

const CUBE = 'docs/project-format-samples/drawn/model/cube.stl'

test('double-clicks an edge, then fills the side of its loop the pointer is on', async ({ page }) => {
  const errors = watchErrors(page)
  await openApp(page)
  await loadModel(page, CUBE)
  await topView(page)
  await page.keyboard.press('k')
  await page.getByRole('button', { name: 'Fill', exact: true }).click()
  const view = (await page.locator('canvas').first().boundingBox())!
  const cx = view.x + view.width / 2
  const cy = view.y + view.height / 2
  // Turn off the top view to see the top and front faces, then zoom out.
  await page.mouse.move(view.x + 60, view.y + view.height * 0.6)
  await page.mouse.down()
  await page.mouse.move(view.x + 60, view.y + view.height * 0.6 - 120, { steps: 10 })
  await page.mouse.up()
  await page.mouse.move(cx, cy)
  await page.mouse.wheel(0, 600)
  await page.waitForTimeout(800)

  // The edge between the two faces runs just above the middle of the view.
  const picked = page.getByText('Move to a side of the loop and click to fill it')
  let edgeY = 0
  for (let y = cy - 140; y <= cy + 60 && !edgeY; y += 4) {
    await page.mouse.move(cx, y)
    await page.mouse.dblclick(cx, y)
    if (await picked.isVisible()) edgeY = y
    else await page.keyboard.press('ControlOrMeta+z')
  }
  expect(edgeY).toBeGreaterThan(0)
  const clear = page.getByRole('button', { name: 'Clear paint' })
  // Picking a loop paints nothing by itself, even once a single click would have.
  await page.waitForTimeout(600)
  await expect(clear).toBeDisabled()
  await page.mouse.move(cx, edgeY - 50)
  await page.screenshot({ path: test.info().outputPath('top-side.png') })
  await page.mouse.move(cx, edgeY + 70)
  await page.screenshot({ path: test.info().outputPath('other-side.png') })

  // Esc drops the loop and leaves the tool open.
  await page.keyboard.press('Escape')
  await expect(picked).toHaveCount(0)
  await expect(page.getByText('Paint model', { exact: true })).toBeVisible()

  await page.mouse.dblclick(cx, edgeY)
  await expect(picked).toBeVisible()
  await page.mouse.move(cx, edgeY + 70)
  await page.mouse.click(cx, edgeY + 70)
  await expect(clear).toBeEnabled()
  await expect(picked).toHaveCount(0)
  await page.screenshot({ path: test.info().outputPath('filled.png') })
  await page.keyboard.press('Escape')

  await page.keyboard.press('w')
  await expect(page.getByRole('button', { name: 'Wireframe', exact: true })).toHaveAttribute('aria-pressed', 'true')
  await page.screenshot({ path: test.info().outputPath('wireframe.png') })

  const saved = unzipSync((await saveProject(page)).bytes)
  const project = JSON.parse(strFromU8(saved['project.json']!)) as { paint: Record<string, unknown>[] }
  expect(project.paint.map((d) => Object.keys(d).sort().join())).toEqual(['center,filamentId,loopEdge'])
  expect(errors).toEqual([])
})
