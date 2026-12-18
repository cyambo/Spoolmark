/**
 * A first visit: the welcome notice, the setup (printer and slicer,
 * filaments, Google Fonts, where to start), then the tour. And the Google
 * Fonts switch, which keeps the text sticker form from reaching Google until
 * the user allows it.
 */
import { expect, test } from '@playwright/test'
import { loadModel, openApp, watchErrors } from './helpers.ts'

test('first visit: notice, setup, then the tour', async ({ page }) => {
  const errors = watchErrors(page)
  await page.goto('/')
  await page.getByRole('button', { name: 'Got it' }).click()

  const setup = page.getByRole('dialog', { name: 'Your printer and slicer' })
  await expect(setup).toBeVisible()

  // Picking a printer picks its maker's slicer and a filament setup.
  const printer = setup.getByRole('combobox')
  await printer.click()
  await printer.fill('X1 Carbon')
  await setup.getByRole('option').first().click()
  await expect(setup.getByRole('group', { name: 'Slicer' }).getByRole('button', { name: 'Bambu' }))
    .toHaveAttribute('aria-pressed', 'true')
  await expect(setup.locator('#setup-printer-filament-setup')).toBeVisible()
  // The sidebar shows the same choice: the setup has no settings of its own.
  await expect(page.locator('.sidebar-left [aria-label=Slicer] [aria-pressed=true]')).toHaveText('Bambu')
  await setup.getByRole('button', { name: 'Next' }).click()

  // Going on from the filaments says they are the user's: the panel notes go.
  await expect(page.getByRole('dialog', { name: 'Your filaments' })).toBeVisible()
  await expect(page.locator('.sidebar .setup-callout')).toHaveCount(2)
  await page.getByRole('button', { name: 'Next' }).click()
  await expect(page.locator('.sidebar .setup-callout')).toHaveCount(0)

  const fonts = page.getByRole('dialog', { name: 'Fonts from Google' })
  await expect(fonts.getByRole('radio', { name: /Don't use Google Fonts/ })).toBeChecked()
  await fonts.getByRole('radio', { name: /Allow Google Fonts/ }).check()
  await fonts.getByRole('button', { name: 'Next' }).click()

  await page.getByRole('dialog', { name: "You're set up" }).getByRole('button', { name: 'Take the tour' }).click()
  await expect(page.getByRole('dialog', { name: 'Welcome to Spoolmark' })).toBeVisible()
  await page.getByRole('button', { name: 'Skip tour' }).click()

  const saved = await page.evaluate(() => ({ ...localStorage }))
  expect(saved['spoolmark.setupSeen']).toBe('1')
  expect(saved['spoolmark-google-fonts']).toBe('1')

  // Next visit: none of it again.
  await page.reload()
  await expect(page.getByRole('button', { name: 'Upload STL / OBJ / 3MF' })).toBeVisible()
  await expect(page.locator('dialog[open]')).toHaveCount(0)
  await expect(page.locator('dialog.tour[open]')).toHaveCount(0)
  expect(errors).toEqual([])
})

test('setup: Try an example opens the gallery instead of the tour', async ({ page }) => {
  const errors = watchErrors(page)
  await page.goto('/')
  await page.getByRole('button', { name: 'Got it' }).click()
  for (let i = 0; i < 3; i++) await page.getByRole('button', { name: 'Next' }).click()
  await page.getByRole('button', { name: 'Try an example' }).click()
  await expect(page.getByRole('dialog', { name: 'Examples' })).toBeVisible()
  await expect(page.locator('dialog.tour[open]')).toHaveCount(0)
  expect(await page.evaluate(() => localStorage.getItem('spoolmark.tourSeen'))).toBe('1')
  expect(errors).toEqual([])
})

test('returning users skip the setup; Help can open it', async ({ page }) => {
  const errors = watchErrors(page)
  // Has taken the tour before the setup existed.
  await page.addInitScript(() => {
    localStorage.setItem('spoolmark.alphaNoticeSeen', '1')
    localStorage.setItem('spoolmark.tourSeen', '1')
  })
  await page.goto('/')
  await expect(page.getByRole('button', { name: 'Upload STL / OBJ / 3MF' })).toBeVisible()
  await expect(page.locator('dialog[open]')).toHaveCount(0)

  await page.getByRole('button', { name: 'Help', exact: true }).click()
  await page.getByRole('button', { name: 'Set up', exact: true }).click()
  await expect(page.getByRole('dialog', { name: 'Your printer and slicer' })).toBeVisible()
  await page.getByRole('button', { name: 'Skip setup' }).click()
  await expect(page.getByRole('dialog', { name: 'Welcome to Spoolmark' })).toBeVisible()
  expect(errors).toEqual([])
})

test('Google Fonts stay off until allowed', async ({ page }) => {
  const errors = watchErrors(page)
  const googleRequests: string[] = []
  page.on('request', (r) => {
    if (/fonts\.(googleapis|gstatic)\.com/.test(r.url())) googleRequests.push(r.url())
  })
  await openApp(page)
  await loadModel(page)
  await page.getByRole('button', { name: 'Add text sticker' }).click()
  await page.getByRole('combobox', { name: 'Font', exact: true }).selectOption('google')
  await expect(page.getByLabel('Google Fonts family')).toHaveCount(0)
  await page.getByRole('button', { name: 'Allow Google Fonts' }).click()
  await expect(page.getByLabel('Google Fonts family')).toBeVisible()

  // The System panel shows the same switch, and turning it off there hides the field.
  await page.locator('[data-panel="system"] .panel-toggle').click()
  const toggle = page.getByRole('checkbox', { name: /Allow Google Fonts/ })
  await expect(toggle).toBeChecked()
  await toggle.uncheck()
  await expect(page.getByLabel('Google Fonts family')).toHaveCount(0)
  expect(googleRequests).toEqual([])
  expect(errors).toEqual([])
})
