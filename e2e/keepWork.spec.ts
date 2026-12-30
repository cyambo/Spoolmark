/**
 * Things that must not cost the user their work or their setup.
 */
import { expect, test, type Page } from '@playwright/test'
import { BENCHY, loadModel, menuCommand, openApp, placeSticker } from './helpers.ts'

/** The autosaved project's JSON, or writes `value` over it. */
function autosaved(page: Page, value?: string) {
  return page.evaluate(
    (next) =>
      new Promise<string | null>((resolve, reject) => {
        // Runs in the page; e2e is type-checked without the DOM library.
        /* eslint-disable @typescript-eslint/no-explicit-any */
        const req = (globalThis as any).indexedDB.open('spoolmark', 1)
        req.onupgradeneeded = () => req.result.createObjectStore('autosave')
        req.onerror = () => reject(req.error)
        req.onsuccess = () => {
          const tx = req.result.transaction('autosave', 'readwrite')
          const store = tx.objectStore('autosave')
          if (next !== null) store.put(next, 'project')
          const got = store.get('project')
          tx.oncomplete = () => {
            req.result.close()
            resolve(got.result ?? null)
          }
        }
      }),
    value ?? null,
  )
}

test('a session that fails to restore is kept', async ({ page }) => {
  await openApp(page)
  const newer = JSON.stringify({ format: 'spoolmark', version: '99.0', filaments: [], stickers: [] })
  // Planted while the app isn't running: just after it opens empty it clears the
  // autosave, which would take this record with it.
  await page.goto('/favicon.svg')
  await autosaved(page, newer)
  await page.goto('/')
  await expect(page.locator('p.status')).toContainText("Couldn't restore your last session")
  // Longer than the autosave's delay.
  await page.waitForTimeout(2_000)
  expect(await autosaved(page)).toBe(newer)
})

test('an example leaves the saved filaments alone, even when the tab closes on it', async ({ page }) => {
  await openApp(page)
  const names = () =>
    page.evaluate(() =>
      (JSON.parse(localStorage.getItem('spoolmark-filaments') ?? '[]') as { name: string }[]).map((f) => f.name),
    )
  await page.evaluate(() =>
    localStorage.setItem(
      'spoolmark-filaments',
      JSON.stringify([
        { id: 'a', name: 'My blue', color: '#0000FF', source: 'manual' },
        { id: 'b', name: 'My red', color: '#FF0000', source: 'manual' },
      ]),
    ),
  )
  await page.reload()
  await menuCommand(page, 'Help', 'Examples')
  await page.locator('dialog[open] li button').first().click()
  await expect(page.locator('p.status')).toContainText('Loaded project')
  expect(await names()).toEqual(['My blue', 'My red'])
  // Opening an example over an open one keeps them too.
  await menuCommand(page, 'Help', 'Examples')
  await page.locator('dialog[open] li button').first().click()
  await expect(page.locator('dialog[open]')).toHaveCount(0)
  await page.waitForTimeout(1_000)
  expect(await names()).toEqual(['My blue', 'My red'])
  await page.reload()
  await expect(page.locator('[data-panel="model"]')).toBeVisible()
  expect(await names()).toEqual(['My blue', 'My red'])
})

test('a replacement model that cannot be read leaves the model and stickers', async ({ page }) => {
  await openApp(page)
  await loadModel(page, BENCHY)
  await placeSticker(page)
  await page.keyboard.press('Escape')
  await page.locator('.sidebar-left input[type=file][accept^=".stl"]').setInputFiles({
    name: 'broken.stl',
    mimeType: 'model/stl',
    buffer: Buffer.from('not a model'),
  })
  await page.getByRole('button', { name: 'Replace model', exact: true }).click()
  await expect(page.locator('p.status')).toContainText('Could not read broken.stl')
  await expect(page.locator('.sticker-list > li')).toHaveCount(1)
  await expect(page.locator('.sidebar-left .meta', { hasText: 'benchy' })).toBeVisible()
})

test('settings restored while an example is open are kept', async ({ page }) => {
  await openApp(page)
  await menuCommand(page, 'Help', 'Examples')
  await page.locator('dialog[open] li button').first().click()
  await expect(page.locator('p.status')).toContainText('Loaded project')
  const filaments = [
    { id: 'a', name: 'Backup blue', color: '#0000FF', source: 'manual' },
    { id: 'b', name: 'Backup red', color: '#FF0000', source: 'manual' },
  ]
  const chooser = page.waitForEvent('filechooser')
  await page.getByRole('menuitem', { name: 'File', exact: true }).click()
  await page.getByRole('menuitem', { name: 'Restore settings…' }).click()
  await (await chooser).setFiles({
    name: 'backup.json',
    mimeType: 'application/json',
    buffer: Buffer.from(
      JSON.stringify({ format: 'spoolmark-settings', version: '1.0', filaments: { loaded: filaments } }),
    ),
  })
  await page.getByRole('dialog', { name: 'Restore settings' }).getByRole('button', { name: 'Restore' }).click()
  await expect(page.locator('p.status')).toContainText('from backup.json')
  await page.reload()
  await expect(page.locator('[data-panel="model"]')).toBeVisible()
  const names = await page.evaluate(() =>
    (JSON.parse(localStorage.getItem('spoolmark-filaments') ?? '[]') as { name: string }[]).map((f) => f.name),
  )
  expect(names).toEqual(['Backup blue', 'Backup red'])
})

test('importing a saved name with another color asks first', async ({ page }) => {
  await openApp(page)
  await page.evaluate(() =>
    localStorage.setItem(
      'spoolmark-my-filaments',
      JSON.stringify([{ id: 'a', name: 'PLA Red', color: '#CC1111', source: 'manual' }]),
    ),
  )
  await page.reload()
  await menuCommand(page, 'Filaments', 'My filaments…')
  const importFile = () =>
    page.getByLabel('Import into My filaments').setInputFiles({
      name: 'spools.json',
      mimeType: 'application/json',
      buffer: Buffer.from(JSON.stringify([{ name: 'PLA Red', color: '#FF0000' }])),
    })
  const saved = () =>
    page.evaluate(() =>
      (JSON.parse(localStorage.getItem('spoolmark-my-filaments') ?? '[]') as { name: string; color: string }[]).map(
        (f) => `${f.name} ${f.color}`,
      ),
    )
  const box = page.getByRole('dialog', { name: 'Same name, different filament' })

  await importFile()
  await box.getByRole('button', { name: 'Cancel' }).click()
  await expect(box).toBeHidden()
  expect(await saved()).toEqual(['PLA Red #CC1111'])

  await importFile()
  await expect(box).toBeVisible()
  // Chromium sends a dialog's close event a frame late: Cancel's can arrive
  // after the box has opened again, and mustn't close it.
  await box.dispatchEvent('close')
  await expect(box).toBeVisible()
  await box.getByRole('button', { name: 'Import' }).click()
  await expect(page.locator('p.status')).toContainText('Imported 1 filament into My filaments')
  expect(await saved()).toEqual(['PLA Red #CC1111', 'PLA Red (2) #FF0000'])
})

test('Save all keeps two filaments that share a name', async ({ page }) => {
  await openApp(page)
  await page.evaluate(() =>
    localStorage.setItem(
      'spoolmark-filaments',
      JSON.stringify([
        { id: 'a', name: 'PLA Red', color: '#FF0000', source: 'manual' },
        { id: 'b', name: 'PLA Red', color: '#AA0000', source: 'manual' },
      ]),
    ),
  )
  await page.reload()
  await menuCommand(page, 'Filaments', 'My filaments…')
  await page.getByRole('button', { name: 'Save all from project' }).click()
  // Both rows show as saved.
  await expect(page.getByRole('button', { name: 'Saved in My filaments · click to remove it' })).toHaveCount(2)
  await expect(page.locator('.filament-manager tbody tr')).toHaveCount(2)
  await expect(page.getByLabel('Name of PLA Red (2)')).toBeVisible()
})

test('saving an edited filament updates it instead of adding a copy', async ({ page }) => {
  await openApp(page)
  const red = { id: 'a', name: 'PLA Red', color: '#FF0000', source: 'manual' }
  await page.evaluate((f) => {
    localStorage.setItem('spoolmark-filaments', JSON.stringify([{ ...f, td: 3 }, { id: 'b', name: 'White', color: '#FFFFFF', source: 'manual' }]))
    localStorage.setItem('spoolmark-my-filaments', JSON.stringify([{ ...f, td: 2 }]))
  }, red)
  await page.reload()
  const saved = () =>
    page.evaluate(() =>
      (JSON.parse(localStorage.getItem('spoolmark-my-filaments') ?? '[]') as { name: string; td?: number }[]).map(
        (f) => `${f.name} ${f.td ?? '-'}`,
      ),
    )
  await page.getByRole('button', { name: 'Saved in My filaments with other values · click to update it' }).click()
  expect(await saved()).toEqual(['PLA Red 3'])
  await menuCommand(page, 'Filaments', 'My filaments…')
  // With spools already saved, the add section starts closed.
  await page.getByText('Add filaments', { exact: true }).click()
  await page.getByRole('button', { name: 'Save all from project' }).click()
  await expect(page.locator('.filament-manager tbody tr')).toHaveCount(2)
  expect(await saved()).toEqual(['PLA Red 3', 'White -'])
})
