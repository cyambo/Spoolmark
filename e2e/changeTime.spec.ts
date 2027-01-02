import { expect, test } from '@playwright/test'
import { loadModel, menuCommand, openApp, placeSticker, topView, watchErrors } from './helpers.ts'

/** "45 s", "12 min", "1 h 05 min": worked out here, not with the app's own formatter. */
function time(seconds: number): string {
  if (seconds < 60) return `${seconds} s`
  const minutes = Math.round(seconds / 60)
  if (minutes < 60) return `${minutes} min`
  return `${Math.floor(minutes / 60)} h ${String(minutes % 60).padStart(2, '0')} min`
}

/** The time shown is the count shown, times Seconds per change, wherever it appears. */
test('shows the swapping time for the changes it counts', async ({ page }) => {
  const errors = watchErrors(page)
  await openApp(page)
  await loadModel(page)
  await topView(page)
  await placeSticker(page)

  const beside = page.getByTestId('change-count')
  await expect(beside).toContainText(/About \d+ color changes? · .+ swapping/)
  const changes = Number(/About (\d+)/.exec((await beside.textContent())!)![1])
  expect(changes).toBeGreaterThan(0)

  await menuCommand(page, 'File', 'Export')
  const estimate = page.getByTestId('change-estimate')
  const value = estimate.locator('.change-estimate-value')
  const shows = (seconds: number) => `About ${changes} ${changes === 1 ? 'change' : 'changes'} · ${time(changes * seconds)}`
  const seconds = estimate.getByRole('spinbutton', { name: 'Seconds per change' })
  // No printer picked: a typical AMS.
  await expect(seconds).toHaveValue('90')
  await expect(value).toHaveText(shows(90))
  if (process.env.SHOT) await page.screenshot({ path: process.env.SHOT })

  // The user's own figure changes the time, not the count, and is kept.
  await seconds.fill('17')
  await seconds.press('Enter')
  await expect(value).toHaveText(shows(17))
  await page.keyboard.press('Escape')
  await expect(beside).toHaveText(`About ${changes} color ${changes === 1 ? 'change' : 'changes'} · ${time(changes * 17)} swapping`)
  await page.reload()
  await expect(page.locator('[data-panel="model"]')).toBeVisible()
  expect(await page.evaluate(() => localStorage.getItem('spoolmark-change-seconds'))).toBe('17')
  expect(errors).toEqual([])
})
