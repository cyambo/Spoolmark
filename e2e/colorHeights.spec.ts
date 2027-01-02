import { expect, test } from '@playwright/test'
import { strFromU8, unzipSync } from 'fflate'
import { downloadExport, loadModel, openApp, placeSticker, topView, updateAllStickers, watchErrors } from './helpers.ts'

/** Mesh parts and the highest vertex of an Orca 3MF export. */
function meshOf(bytes: Uint8Array) {
  const zip = unzipSync(bytes)
  const xml = Object.entries(zip)
    .filter(([name]) => name.endsWith('.model'))
    .map(([, data]) => strFromU8(data))
    .join('')
  const zs = [...xml.matchAll(/<vertex [^>]*z="([^"]+)"/g)].map((m) => Number(m[1]))
  return { top: zs.reduce((a, b) => Math.max(a, b), -Infinity), triangles: xml.match(/<triangle /g)!.length, vertices: zs.length }
}

test('one color can stand higher, or be skipped', async ({ page }) => {
  const errors = watchErrors(page)
  await openApp(page)
  await loadModel(page)
  await topView(page)
  await placeSticker(page)
  // Heights are for On top stickers; new ones are Flush.
  await updateAllStickers(page, { mode: 'raise' })
  await page.getByRole('button', { name: 'Color', exact: true }).click()

  const heights = page.getByRole('spinbutton', { name: /^Height of / })
  await expect(heights.first()).toBeVisible({ timeout: 30_000 })
  const colors = await heights.count()
  expect(colors).toBeGreaterThan(1)
  const names = await heights.evaluateAll((els) => els.map((e) => e.getAttribute('aria-label')))
  const before = meshOf((await downloadExport(page, /^Download 3MF for/)).bytes)

  // Raise one color: the Thickness follows it, and the others stay where they were.
  const was = Number(await heights.first().inputValue())
  await heights.first().fill(String(was + 1))
  await heights.first().press('Enter')
  await expect(heights.nth(1)).toHaveValue(String(was))
  await expect(heights.first()).toHaveValue(String(was + 1))
  // Still the same colors: a thicker match would have picked others.
  await page.waitForTimeout(1500)
  expect(await heights.evaluateAll((els) => els.map((e) => e.getAttribute('aria-label')))).toEqual(names)
  await page.waitForTimeout(1500)
  if (process.env.SHOT) await page.screenshot({ path: process.env.SHOT })
  const raised = meshOf((await downloadExport(page, /^Download 3MF for/)).bytes)
  expect(raised.top - before.top).toBeGreaterThan(0.9)

  // Skipped colors leave the export and stay listed, so they can come back.
  const skip = page.getByRole('button', { name: /^Skip / }).first()
  await skip.click()
  await expect(skip).toHaveAttribute('aria-pressed', 'true')
  await page.waitForTimeout(1500)
  const skipped = meshOf((await downloadExport(page, /^Download 3MF for/)).bytes)
  expect(skipped.triangles).toBeLessThan(raised.triangles)
  await skip.click()
  await expect(skip).toHaveAttribute('aria-pressed', 'false')
  expect(errors).toEqual([])
})
