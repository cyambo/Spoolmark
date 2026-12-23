/**
 * A first visit: one short welcome card (See a demo / Open my model), no
 * setup or tour in the way. The setup and tour open from Help.
 */
import { expect, test } from '@playwright/test'
import { menuCommand, watchErrors } from './helpers.ts'

/** Dismiss the welcome the way a person who wants to look around does. */
async function skipWelcome(page: import('@playwright/test').Page) {
  await page.goto('/')
  await expect(page.getByRole('dialog', { name: 'Welcome to Spoolmark' })).toBeVisible()
  await page.keyboard.press('Escape')
  await expect(page.locator('dialog[open]')).toHaveCount(0)
}

/** Open the setup from Help, as a first-time visitor would. */
async function openSetup(page: import('@playwright/test').Page) {
  await page.getByRole('button', { name: 'Help', exact: true }).click()
  await page.getByRole('button', { name: 'Set up', exact: true }).click()
  await expect(page.getByRole('dialog', { name: 'Your printer and slicer' })).toBeVisible()
}

test('first visit: the demo opens in one click, then offers the tour', async ({ page }) => {
  const errors = watchErrors(page)
  await page.goto('/')
  const welcome = page.getByRole('dialog', { name: 'Welcome to Spoolmark' })
  await expect(welcome).toBeVisible()
  // The alpha details are folded away, not a wall of text.
  await expect(welcome.getByText('built with AI')).toBeHidden()
  await welcome.getByRole('button', { name: 'See a demo' }).click()

  // The mug and its badge load; no setup or tour opens over them.
  await expect(page.locator('.sidebar-left .meta', { hasText: 'mug' })).toBeVisible()
  await expect(page.locator('.sidebar-right').getByText('Spoolmark logo').first()).toBeVisible()
  await expect(page.locator('dialog[open]')).toHaveCount(0)
  const hint = page.getByRole('region', { name: 'About the demo' })
  await expect(hint).toBeVisible()
  await expect(page.getByRole('region', { name: /^Print photos/ })).toHaveCount(0)

  await hint.getByRole('button', { name: 'Take the tour' }).click()
  await expect(page.getByRole('dialog', { name: 'Welcome to Spoolmark' })).toBeVisible()
  await page.getByRole('button', { name: 'Skip tour' }).click()

  // Next visit: none of it again.
  await page.reload()
  await expect(page.getByRole('button', { name: 'Upload STL / OBJ / 3MF' })).toBeVisible()
  await expect(page.locator('dialog[open]')).toHaveCount(0)
  expect(errors).toEqual([])
})

test('first visit: the demo opens once, so its stickers can be selected', async ({ page }) => {
  const errors = watchErrors(page)
  await page.goto('/')
  await page.getByRole('dialog', { name: 'Welcome to Spoolmark' }).getByRole('button', { name: 'See a demo' }).click()
  const items = page.locator('.sticker-item')
  await expect(items).toHaveCount(2)
  await expect(page.getByRole('region', { name: 'About the demo' })).toBeVisible()
  // Picking another sticker must stick: a demo that reloaded itself would
  // put the selection back on the last one.
  await items.first().click()
  await expect(items.first()).toHaveClass(/active/)
  await page.waitForTimeout(3000)
  await expect(items.first()).toHaveClass(/active/)
  expect(errors).toEqual([])
})

test('first visit: Open my model goes to the file picker', async ({ page }) => {
  const errors = watchErrors(page)
  await page.goto('/')
  const chooser = page.waitForEvent('filechooser')
  await page.getByRole('button', { name: 'Open my model' }).click()
  await chooser
  expect(errors).toEqual([])
})

test('the demo has nothing for the print check to flag', async ({ page }) => {
  await page.goto('/')
  await page.getByRole('dialog', { name: 'Welcome to Spoolmark' }).getByRole('button', { name: 'See a demo' }).click()
  const rows = page.locator('.sticker-list > li')
  await expect(rows).toHaveCount(2)
  // A warning only shows once its check has run, so wait for each sticker's
  // check to say it is fine before looking for warnings.
  const fine = page.getByText(/^Print check: fine/)
  for (const [i, name] of ['Spoolmark logo', 'SPOOLMARK'].entries()) {
    await rows.nth(i).click({ position: { x: 100, y: 15 } })
    await expect(page.locator('.sidebar-right').getByRole('textbox', { name: 'Name', exact: true })).toHaveValue(name)
    await expect(fine).toBeVisible()
  }
  await expect(rows.filter({ hasText: 'print check' })).toHaveCount(0)
})

test('the empty view offers the demo', async ({ page }) => {
  const errors = watchErrors(page)
  await skipWelcome(page)
  await page.getByRole('button', { name: 'or see a demo' }).click()
  await expect(page.getByRole('region', { name: 'About the demo' })).toBeVisible()
  expect(errors).toEqual([])
})

test('opening your own model after the demo ends it', async ({ page }) => {
  const errors = watchErrors(page)
  await skipWelcome(page)
  await page.getByRole('button', { name: 'or see a demo' }).click()
  await expect(page.getByRole('region', { name: 'About the demo' })).toBeVisible()
  await page.locator('.sidebar-left input[type=file][accept^=".stl"]').setInputFiles('testdata/fixtures/models/gear.stl')
  // The demo's stickers aren't the visitor's work: no "Replace model?" question.
  await expect(page.getByRole('dialog', { name: 'Replace model?' })).toHaveCount(0)
  await expect(page.locator('.sidebar-left .meta', { hasText: 'gear' })).toBeVisible()
  await expect(page.getByRole('region', { name: 'About the demo' })).toHaveCount(0)
  expect(errors).toEqual([])
})

test('returning users see no welcome; Help can open the setup', async ({ page }) => {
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
  await skipWelcome(page)
  await openSetup(page)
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
  await skipWelcome(page)
  await openSetup(page)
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
