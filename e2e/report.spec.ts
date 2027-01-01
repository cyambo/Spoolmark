import { expect, test } from '@playwright/test'
import { unzipSync } from 'fflate'
import fs from 'node:fs'
import { loadModel, openApp, watchErrors } from './helpers.js'

test('Report a bug downloads a zip and opens the issue', async ({ page, context }) => {
  const errors = watchErrors(page)
  // The issue page is GitHub's: answer it here.
  await context.route('https://github.com/**', (route) => route.fulfill({ body: 'issue' }))
  await openApp(page)
  await loadModel(page)
  await page.getByRole('button', { name: 'Report a bug' }).click()
  const dialog = page.getByRole('dialog', { name: 'Report a bug' })
  await expect(dialog.getByRole('checkbox', { name: 'Include project' })).not.toBeChecked()
  await dialog.getByRole('checkbox', { name: 'Include project' }).check()

  const download = page.waitForEvent('download')
  const popup = context.waitForEvent('page')
  await dialog.getByRole('link', { name: 'Download zip and open issue' }).click()
  const zip = await download
  expect(zip.suggestedFilename()).toBe('spoolmark-report.zip')
  const files = unzipSync(fs.readFileSync(await zip.path()))
  expect(Object.keys(files).sort()).toEqual(['project.spoolmark', 'screenshot.png'])
  expect((await popup).url()).toContain('template=bug_report.yml')
  await expect(dialog.getByRole('status')).toContainText('spoolmark-report.zip')
  expect(errors).toEqual([])
})
