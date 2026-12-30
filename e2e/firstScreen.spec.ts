/**
 * The first screens a visitor sees, in small windows: nothing may cover or
 * spill out of the 3D view.
 */
import { expect, test, type Locator, type Page } from '@playwright/test'
import { openApp } from './helpers.ts'

async function box(locator: Locator) {
  const b = await locator.boundingBox()
  expect(b).not.toBeNull()
  return { left: b!.x, right: b!.x + b!.width, top: b!.y, bottom: b!.y + b!.height }
}

async function openDemo(page: Page) {
  await page.getByRole('button', { name: 'or see a demo' }).click()
  const note = page.getByRole('region', { name: 'About the demo' })
  await expect(note).toBeVisible()
  return note
}

test('the demo note sits low in the view, clear of the logo and the gizmo', async ({ page }) => {
  await page.setViewportSize({ width: 1280, height: 720 })
  await openApp(page)
  const note = await box(await openDemo(page))
  const view = await box(page.locator('.viewer'))
  expect(note.left).toBeGreaterThanOrEqual(view.left)
  expect(note.right).toBeLessThanOrEqual(view.right)
  expect(note.top).toBeGreaterThan((view.top + view.bottom) / 2)
  expect(note.bottom).toBeLessThanOrEqual((await box(page.locator('.view-controls'))).top)
})

test('the axis gizmo sits below the menus, however they wrap', async ({ page }) => {
  await openApp(page)
  for (const width of [1440, 1024]) {
    await page.setViewportSize({ width, height: 700 })
    const menus = await box(page.locator('.menubar'))
    expect((await box(page.locator('.axis-gizmo'))).top).toBeGreaterThanOrEqual(menus.bottom)
  }
})

test('on a phone the demo button stays in the view and the note goes under it', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 })
  await openApp(page)
  const view = await box(page.locator('.viewer'))
  const button = await box(page.getByRole('button', { name: 'or see a demo' }))
  expect(button.bottom).toBeLessThanOrEqual(view.bottom)
  const note = await box(await openDemo(page))
  expect(note.top).toBeGreaterThanOrEqual((await box(page.locator('.viewer'))).bottom)
  expect(note.left).toBeGreaterThanOrEqual(0)
  expect(note.right).toBeLessThanOrEqual(390)
})
