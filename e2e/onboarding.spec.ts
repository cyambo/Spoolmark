/**
 * A first visit: the welcome notice, the setup (printer and slicer,
 * filaments and the TD-1S, Google Fonts, where to start), then the tour.
 */
import { expect, test } from '@playwright/test'
import { menuCommand, watchErrors } from './helpers.ts'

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
  await fonts.getByRole('radio', { name: /Don't use Google Fonts/ }).check()
  await fonts.getByRole('button', { name: 'Next' }).click()

  await page.getByRole('dialog', { name: "You're set up" }).getByRole('button', { name: 'Take the tour' }).click()
  await expect(page.getByRole('dialog', { name: 'Welcome to Spoolmark' })).toBeVisible()
  await page.getByRole('button', { name: 'Skip tour' }).click()

  const saved = await page.evaluate(() => ({ ...localStorage }))
  expect(saved['spoolmark.setupSeen']).toBe('1')
  expect(saved['spoolmark-google-fonts']).toBe('off')

  // Next visit: none of it again.
  await page.reload()
  await expect(page.getByRole('button', { name: 'Upload STL / OBJ / 3MF' })).toBeVisible()
  await expect(page.locator('dialog[open]')).toHaveCount(0)
  await expect(page.locator('dialog.tour[open]')).toHaveCount(0)
  expect(errors).toEqual([])
})

const ONE_EXAMPLE = JSON.stringify({
  examples: [{ id: 'demo', title: 'Demo', description: 'A demo.', project: 'demo/demo.spoolmark', photos: [] }],
})

test('setup: Try an example opens the gallery instead of the tour', async ({ page }) => {
  const errors = watchErrors(page)
  await page.route('**/examples/manifest.json', (route) =>
    route.fulfill({ contentType: 'application/json', body: ONE_EXAMPLE }),
  )
  await page.goto('/')
  await page.getByRole('button', { name: 'Got it' }).click()
  for (let i = 0; i < 3; i++) await page.getByRole('button', { name: 'Next' }).click()
  await page.getByRole('button', { name: 'Try an example' }).click()
  await expect(page.getByRole('dialog', { name: 'Examples' })).toBeVisible()
  await expect(page.locator('dialog.tour[open]')).toHaveCount(0)
  expect(await page.evaluate(() => localStorage.getItem('spoolmark.tourSeen'))).toBe('1')
  expect(errors).toEqual([])
})

test('setup: Try an example is not offered while the gallery is empty', async ({ page }) => {
  const errors = watchErrors(page)
  await page.route('**/examples/manifest.json', (route) =>
    route.fulfill({ contentType: 'application/json', body: '{"examples":[]}' }),
  )
  await page.goto('/')
  await page.getByRole('button', { name: 'Got it' }).click()
  for (let i = 0; i < 3; i++) await page.getByRole('button', { name: 'Next' }).click()
  await expect(page.getByRole('button', { name: 'Take the tour' })).toBeVisible()
  await expect(page.getByRole('button', { name: 'Open a model' })).toBeVisible()
  await expect(page.getByRole('button', { name: 'Try an example' })).toHaveCount(0)
  expect(errors).toEqual([])
})

test('the Controls box starts collapsed and remembers being opened', async ({ page }) => {
  const errors = watchErrors(page)
  await page.addInitScript(() => {
    for (const k of ['spoolmark.alphaNoticeSeen', 'spoolmark.setupSeen', 'spoolmark.tourSeen']) localStorage.setItem(k, '1')
  })
  await page.goto('/')
  const box = page.getByLabel('View controls')
  await expect(box.getByRole('button', { name: 'Controls' })).toBeVisible()
  await expect(box.locator('dl')).toHaveCount(0)
  await box.getByRole('button', { name: 'Controls' }).click()
  await expect(box.locator('dl')).toBeVisible()
  await page.reload()
  await expect(page.getByLabel('View controls').locator('dl')).toBeVisible()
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
  await page.getByRole('button', { name: 'Skip tour' }).click()

  // And from the Help menu.
  await menuCommand(page, 'Help', 'Set up')
  await expect(page.getByRole('dialog', { name: 'Your printer and slicer' })).toBeVisible()
  expect(errors).toEqual([])
})

test('the setup asks about Google Fonts with the Preferences switch', async ({ page }) => {
  const errors = watchErrors(page)
  await page.goto('/')
  await page.getByRole('button', { name: 'Got it' }).click()
  for (let i = 0; i < 2; i++) await page.getByRole('button', { name: 'Next' }).click()
  const fonts = page.getByRole('dialog', { name: 'Fonts from Google' })
  // On unless turned off, as in Preferences.
  await expect(fonts.getByRole('radio', { name: /Allow Google Fonts/ })).toBeChecked()
  await fonts.getByRole('radio', { name: /Don't use Google Fonts/ }).check()
  expect(await page.evaluate(() => localStorage.getItem('spoolmark-google-fonts'))).toBe('off')
  await fonts.getByRole('button', { name: 'Next' }).click()
  // Open a model goes straight to the file picker.
  const chooser = page.waitForEvent('filechooser')
  await page.getByRole('button', { name: 'Open a model' }).click()
  await chooser

  await menuCommand(page, 'File', 'Preferences')
  const prefs = page.getByRole('dialog', { name: 'Preferences' })
  await expect(prefs.getByRole('checkbox', { name: 'Allow Google Fonts' })).not.toBeChecked()
  expect(errors).toEqual([])
})

test('the setup asks about the TD-1S with the Preferences switch', async ({ page }) => {
  const errors = watchErrors(page)
  await page.goto('/')
  await page.getByRole('button', { name: 'Got it' }).click()
  await page.getByRole('button', { name: 'Next' }).click()
  const step = page.getByRole('dialog', { name: 'Your filaments' })
  // Off until turned on, so nobody is offered a scanner they don't have.
  const td1s = step.getByRole('checkbox', { name: /I have a TD-1S scanner/ })
  await expect(td1s).not.toBeChecked()
  await expect(step.getByRole('button', { name: 'Scan with TD-1 (USB)' })).toHaveCount(0)
  await td1s.check()
  expect(await page.evaluate(() => localStorage.getItem('spoolmark-td1s'))).toBe('on')
  await step.getByRole('button', { name: 'Skip setup' }).click()
  await page.getByRole('button', { name: 'Skip tour' }).click()

  // The Filaments panel shows the scan button now; Preferences turns it off again.
  const panelScan = page.locator('[data-panel="filaments"]').getByRole('button', { name: 'Scan with TD-1 (USB)' })
  await expect(panelScan).toBeVisible()
  await menuCommand(page, 'File', 'Preferences')
  const prefs = page.getByRole('dialog', { name: 'Preferences' })
  const pref = prefs.getByRole('checkbox', { name: 'Use a TD-1S scanner' })
  await expect(pref).toBeChecked()
  await pref.uncheck()
  await prefs.getByRole('button', { name: 'Done' }).click()
  await expect(panelScan).toHaveCount(0)
  expect(errors).toEqual([])
})
