/**
 * The main path through the app, the way a person uses it: load a model, put a
 * sticker on it, change it, undo, export 3MF and GLB, save the project and
 * open it again. Fails on any console error along the way.
 */
import { expect, test, type Page } from '@playwright/test'
import { unzipSync, strFromU8 } from 'fflate'
import fs from 'node:fs'
import {
  clickModel,
  downloadExport,
  loadModel,
  menuCommand,
  openPrinterSettings,
  closePrinterSettings,
  openApp,
  placeSticker,
  stickerCount,
  watchErrors,
  saveProject,
  confirmProjectName,
  openStickerSettings,
  closeStickerSettings,
  CHECKER,
  waitForAutosave,
} from './helpers.ts'

test('load, place, edit, undo, export and reopen', async ({ page }) => {
  // Close to the time limit on CI's software-rendered browser.
  test.slow()
  const errors = watchErrors(page)
  await openApp(page)
  await loadModel(page)
  await placeSticker(page)

  // Edit: switch to Project, then undo back to Wrap.
  const project = page.getByRole('button', { name: 'Project', exact: true })
  const wrap = page.getByRole('button', { name: 'Wrap', exact: true })
  await openStickerSettings(page, 'Settings')
  await expect(wrap).toHaveAttribute('aria-pressed', 'true')
  await project.click()
  await expect(project).toHaveAttribute('aria-pressed', 'true')
  await closeStickerSettings(page)
  await menuCommand(page, 'Edit', 'Undo')
  await openStickerSettings(page, 'Settings')
  await expect(wrap).toHaveAttribute('aria-pressed', 'true')
  await closeStickerSettings(page)

  // 3MF: the model plus at least one sticker part.
  const threeMf = await downloadExport(page, /^Download 3MF for/)
  expect(threeMf.name).toMatch(/\.3mf$/)
  const zip = unzipSync(threeMf.bytes)
  const modelFiles = Object.keys(zip).filter((f) => f.endsWith('.model'))
  expect(modelFiles.length).toBeGreaterThan(0)
  const objects = modelFiles.reduce(
    (n, f) => n + (strFromU8(zip[f]!).match(/<object\b/g)?.length ?? 0),
    0,
  )
  expect(objects, '3MF holds the model and the sticker').toBeGreaterThanOrEqual(2)

  // GLB: a binary glTF.
  const glb = await downloadExport(page, 'Download full-color GLB')
  expect(glb.name).toMatch(/\.glb$/)
  expect(strFromU8(glb.bytes.slice(0, 4))).toBe('glTF')

  // Save, start again, open the saved project: the sticker comes back.
  const saved = await saveProject(page)
  expect(saved.name).toMatch(/\.spoolmark$/)
  const savedZip = unzipSync(saved.bytes)
  const project1 = JSON.parse(strFromU8(savedZip['project.json']!))
  expect(project1.stickers).toHaveLength(1)
  expect(Object.keys(savedZip).some((f) => f.startsWith('model/'))).toBe(true)
  fs.writeFileSync(test.info().outputPath('saved.spoolmark'), saved.bytes)
  // Autosave: a reload brings the session back.
  await expect(page.getByText('Saved in this browser')).toBeVisible()
  await page.reload()
  await expect(page.locator('.sticker-list > li')).toHaveCount(1)
  await expect(page.locator('p.status')).toContainText('Restored your last session')
  await expect(page.getByText(/Welcome back: reopened/)).toBeVisible()
  await page.getByRole('button', { name: 'Got it' }).click()
  await expect(page.getByText(/Welcome back: reopened/)).toHaveCount(0)
  // Without the autosave, the saved file opens it.
  await page.evaluate(
    () =>
      new Promise((resolve) => {
        // Runs in the page; e2e is type-checked without the DOM library.
        type Req = { onsuccess: unknown; onerror: unknown; onblocked: unknown }
        const idb = (globalThis as unknown as { indexedDB: { deleteDatabase(name: string): Req } }).indexedDB
        const req = idb.deleteDatabase('spoolmark')
        req.onsuccess = req.onerror = req.onblocked = () => resolve(null)
      }),
  )
  await page.reload()
  await expect(page.locator('[data-panel="model"]')).toBeVisible()
  await expect(page.locator('.sticker-list > li')).toHaveCount(0)
  await page
    .locator('input[type=file][accept^=".spoolmark"]')
    .setInputFiles(test.info().outputPath('saved.spoolmark'))
  await expect(page.locator('.sticker-list > li')).toHaveCount(1)
  await expect(page.locator('.sidebar-left .meta', { hasText: 'benchy' })).toBeVisible()

  expect(errors).toEqual([])
})

test('stamp, merge, ungroup, duplicate, delete and undo', async ({ page }) => {
  const errors = watchErrors(page)
  await openApp(page)
  await loadModel(page)
  await placeSticker(page, 2)
  expect(await stickerCount(page)).toBe(2)

  // Two stamps: the app offers to merge them into one group.
  await page.getByRole('button', { name: 'Merge into one' }).click()
  await expect(page.locator('.group-members button')).toHaveCount(2)
  await page.getByRole('button', { name: 'Ungroup', exact: true }).click()
  await expect(page.locator('.group-members')).toHaveCount(0)
  expect(await stickerCount(page)).toBe(2)

  // Both stay selected after Ungroup: pick one to duplicate.
  await page.locator('.sticker-list .sticker-item').first().click()
  await page.getByRole('button', { name: 'Duplicate', exact: true }).click()
  await expect.poll(() => stickerCount(page)).toBe(3)
  await page.locator('.sticker-list > li').last().getByRole('button', { name: 'Delete' }).click()
  await expect.poll(() => stickerCount(page)).toBe(2)
  await menuCommand(page, 'Edit', 'Undo')
  await expect.poll(() => stickerCount(page)).toBe(3)
  await menuCommand(page, 'Edit', 'Redo')
  await expect.poll(() => stickerCount(page)).toBe(2)
  expect(errors).toEqual([])
})

test('clicking a sticker in the view selects it in the list', async ({ page }) => {
  const errors = watchErrors(page)
  await openApp(page)
  await loadModel(page)
  // Stamped at 0.45 and 0.55 across the view; the camera never moves.
  await placeSticker(page, 2)
  await page.getByRole('button', { name: 'Keep separate' }).click()
  const rows = page.locator('.sticker-list .sticker-item')
  await rows.nth(0).click()
  await expect(rows.nth(0)).toHaveClass(/\bactive\b/)

  // Stickers placed in Sticker mode used to stay unclickable after it ended.
  // The list shows the top of the stack first: the second row is the first stamp.
  await clickModel(page, 0.45, 0.5)
  await expect(rows.nth(1)).toHaveClass(/\bactive\b/)
  await expect(rows.nth(0)).not.toHaveClass(/\bactive\b/)
  expect(errors).toEqual([])
})

test('sticker width and height step, take typed values and keep the aspect when locked', async ({
  page,
}) => {
  const errors = watchErrors(page)
  await openApp(page)
  await loadModel(page)
  await placeSticker(page)
  const size = () =>
    page.evaluate(() => {
      const s = (
        globalThis as unknown as {
          __spoolmark: { getStickers(): { width: number; height: number }[] }
        }
      ).__spoolmark.getStickers()[0]
      return [s.width, s.height]
    })
  const place = page.getByRole('group', { name: 'Sticker size' })
  const width = place.getByRole('spinbutton', { name: 'Width (mm)' })
  const height = place.getByRole('spinbutton', { name: 'Height (mm)' })
  const lock = place.getByRole('button', { name: 'Lock aspect ratio' })
  await expect(lock).toHaveAttribute('aria-pressed', 'true')

  // Locked: a step on the width scales the height with it.
  await width.fill('20')
  await expect.poll(size).toEqual([20, 20])
  await place.getByRole('button', { name: 'Increase Width (mm) by 1' }).click()
  await expect.poll(size).toEqual([21, 21])
  await height.press('ArrowDown')
  await expect.poll(size).toEqual([20, 20])

  // Unlocked: each edge moves alone.
  await lock.click()
  await expect(lock).toHaveAttribute('aria-pressed', 'false')
  await place.getByRole('button', { name: 'Increase Height (mm) by 1' }).click()
  await expect.poll(size).toEqual([20, 21])
  await width.press('Shift+ArrowUp')
  await expect.poll(size).toEqual([30, 21])

  // One undo step per press.
  await menuCommand(page, 'Edit', 'Undo')
  await expect.poll(size).toEqual([20, 21])

  // The ▲ ▼ buttons don't open the slider; clicking the typed part does.
  const slider = place.getByRole('slider', { name: 'Width (mm) slider' })
  await expect(slider).toHaveCount(0)
  await width.click()
  await expect(slider).toBeVisible()
  await lock.click() // locked again: 20 × 21
  await width.click()
  await slider.fill('500') // halfway along 2–240 mm
  await expect.poll(size).toEqual([121, 127.05])
  await slider.press('Escape')
  await expect(slider).toHaveCount(0)
  expect(errors).toEqual([])
})

test('position arrows move the sticker at once, one undo step per press', async ({ page }) => {
  const errors = watchErrors(page)
  await openApp(page)
  await loadModel(page)
  await placeSticker(page)
  const position = () =>
    page.evaluate(() =>
      (
        globalThis as unknown as { __spoolmark: { getStickers(): { position: number[] }[] } }
      ).__spoolmark.getStickers()[0]!.position,
    )
  const bar = page.getByRole('group', { name: 'Sticker position' })
  await expect(bar).toBeVisible()
  const start = await position()

  // The sticker stays on the surface, so an axis pointing out of it can't move it.
  let axis = ''
  for (const name of ['X', 'Z', 'Y']) {
    await bar.getByRole('button', { name: `Increase ${name} position (mm) by 1` }).click()
    if (String(await position()) !== String(start)) {
      axis = name
      break
    }
  }
  expect(axis).not.toBe('')
  const stepped = await position()
  await bar.getByRole('spinbutton', { name: `${axis} position (mm)` }).press('ArrowUp')
  await expect.poll(position).not.toEqual(stepped)

  await menuCommand(page, 'Edit', 'Undo')
  await expect.poll(position).toEqual(stepped)
  await menuCommand(page, 'Edit', 'Undo')
  await expect.poll(position).toEqual(start)
  expect(errors).toEqual([])
})

test('model size fields step by one and apply typed values on Enter', async ({ page }) => {
  const errors = watchErrors(page)
  await openApp(page)
  await loadModel(page)
  const sizes = page.getByRole('group', { name: 'Model size' })
  const width = sizes.getByRole('spinbutton', { name: 'Width (mm)' })
  const scale = page.getByRole('spinbutton', { name: 'Scale (%)' })
  await expect(scale).toHaveValue('100')

  await width.fill('100')
  await width.press('Enter')
  await expect(width).toHaveValue('100')
  await sizes.getByRole('button', { name: 'Increase Width (mm) by 1' }).click()
  await expect(width).toHaveValue('101')
  await width.press('ArrowDown')
  await expect(width).toHaveValue('100')
  const pct = Number(await scale.inputValue())

  await page.getByRole('button', { name: 'Increase Scale (%) by 1' }).click()
  await expect(scale).toHaveValue(String(Math.round((pct + 1) * 10) / 10))

  // The slider applies when let go of: End takes it to 1000 % of the file size.
  await width.click()
  const slider = sizes.getByRole('slider', { name: 'Width (mm) slider' })
  await slider.press('End')
  await expect(scale).toHaveValue('1000')
  expect(errors).toEqual([])
})

test('help opens from the keyboard and from a section', async ({ page }) => {
  const errors = watchErrors(page)
  await openApp(page)
  await page.keyboard.press('?')
  await expect(page.getByRole('dialog')).toBeVisible()
  await page.keyboard.press('Escape')
  await expect(page.getByRole('dialog')).toHaveCount(0)

  await loadModel(page)
  await placeSticker(page)
  await openStickerSettings(page, 'Settings')
  await page.getByRole('button', { name: 'Help: Height' }).click()
  await expect(page.locator('.help-content h3')).toContainText('Height')
  expect(errors).toEqual([])
})

test('new project asks first, then clears the model and stickers', async ({ page }) => {
  const errors = watchErrors(page)
  await openApp(page)
  await loadModel(page)
  await placeSticker(page)
  await expect(page.locator('.sticker-list > li')).toHaveCount(1)
  await menuCommand(page, 'File', 'New project')
  const dialog = page.getByRole('dialog', { name: 'Start a new project?' })
  await expect(dialog).toBeVisible()
  await dialog.getByRole('button', { name: 'Cancel' }).click()
  await expect(page.locator('.sticker-list > li')).toHaveCount(1)
  await menuCommand(page, 'File', 'New project')
  await dialog.getByRole('button', { name: 'New project' }).click()
  await expect(page.locator('.sticker-list > li')).toHaveCount(0)
  await expect(page.locator('.sidebar-left .meta', { hasText: 'benchy' })).toHaveCount(0)
  await page.getByRole('menuitem', { name: 'File', exact: true }).click()
  await expect(page.getByRole('menuitem', { name: /^New project/ })).toBeDisabled()
  expect(errors).toEqual([])
})

test('group separate copies, adjust the image, undo a printer change', async ({ page }) => {
  // Two image edits on a group of wrapped stickers: each reprojects both copies,
  // which is slow on CI's software WebGL.
  test.slow()
  const errors = watchErrors(page)
  await openApp(page)
  await loadModel(page)
  await placeSticker(page, 2)
  await page.getByRole('button', { name: 'Keep separate' }).click()
  const groups = () =>
    page.evaluate(() =>
      (globalThis as unknown as { __spoolmark: { getStickers(): { groupId?: string }[] } }).__spoolmark
        .getStickers()
        .map((s) => s.groupId ?? null),
    )
  expect(await groups()).toEqual([null, null])

  // Kept separate: the selected stamp can still be grouped with the other one.
  await page.getByRole('button', { name: 'Select copies' }).click()
  await page.getByRole('button', { name: 'Group', exact: true }).click()
  await expect(page.locator('.group-members button')).toHaveCount(2)
  const [a, b] = await groups()
  expect(a).toBeTruthy()
  expect(b).toBe(a)

  // The sliders live in Edit image: nothing changes until Done, which saves
  // them on the sticker and its group. Reset adjustments in the sidebar clears them.
  type Probe = { __spoolmark: { getStickers(): { adjust?: Record<string, number>; width: number; height: number }[] } }
  const stickers = () => page.evaluate(() => (globalThis as unknown as Probe).__spoolmark.getStickers())
  await openStickerSettings(page, 'Settings')
  await page.getByRole('button', { name: 'Edit image…' }).click()
  const edit = page.getByRole('dialog', { name: 'Edit image' })
  await expect(edit).toBeVisible()
  const brightness = edit.getByRole('spinbutton', { name: /Brightness/ })
  await brightness.fill('40')
  await brightness.press('Enter')
  await edit.getByRole('tab', { name: /^Color/ }).click()
  await expect(edit.getByRole('spinbutton', { name: /Brightness/ })).toHaveCount(0)
  const warmth = edit.getByRole('spinbutton', { name: /Warmth/ })
  await warmth.fill('25')
  await warmth.press('Enter')
  expect((await stickers()).map((s) => s.adjust ?? null)).toEqual([null, null])
  await edit.getByRole('button', { name: 'Done' }).click()
  await expect(edit).toBeHidden()
  await expect
    .poll(async () => (await stickers()).map((s) => s.adjust ?? null))
    .toEqual([
      { brightness: 40, warmth: 25 },
      { brightness: 40, warmth: 25 },
    ])
  await expect(page.locator('.adjust-summary')).toContainText('Brightness +40, Warmth +25')
  await page.getByRole('button', { name: 'Reset adjustments' }).click()
  await expect(page.getByRole('button', { name: 'Reset adjustments' })).toHaveCount(0)

  // A 16:9 crop gives both copies the new shape.
  await page.getByRole('button', { name: 'Edit image…' }).click()
  await edit.getByRole('tab', { name: 'Crop' }).click()
  await edit.getByRole('button', { name: '16:9' }).click()
  await edit.getByRole('button', { name: 'Done' }).click()
  await expect(edit).toBeHidden()
  await expect
    .poll(async () => (await stickers()).map((s) => Math.round((s.width / s.height) * 100) / 100))
    .toEqual([1.78, 1.78])
  await closeStickerSettings(page)
  await menuCommand(page, 'Edit', 'Undo')
  await expect.poll(async () => (await stickers()).every((s) => Math.abs(s.width / s.height - 16 / 9) > 0.02)).toBe(true)

  // A printer change undoes and redoes like a sticker change.
  const nozzle = page.getByRole('group', { name: 'Nozzle' })
  const settings = page.getByRole('dialog', { name: 'Printer settings' })
  await openPrinterSettings(page)
  await nozzle.getByRole('button', { name: '0.6 mm' }).click()
  await expect(nozzle.getByRole('button', { name: '0.6 mm' })).toHaveAttribute('aria-pressed', 'true')
  await settings.getByRole('button', { name: 'Done' }).click()
  const row = page.getByRole('button', { name: /^Nozzle/ })
  await menuCommand(page, 'Edit', 'Undo')
  await expect(row).toContainText('0.4 mm')
  await menuCommand(page, 'Edit', 'Redo')
  await expect(row).toContainText('0.6 mm')
  expect(errors).toEqual([])
})

test('Edit image turns the picture, sets a preset, saves one and drops a color', async ({ page }) => {
  // Two Done presses, each reprojecting the sticker on CI's software WebGL.
  test.slow()
  const errors = watchErrors(page)
  await openApp(page)
  await loadModel(page)
  await placeSticker(page)
  type Probe = { __spoolmark: { getStickers(): { adjust?: Record<string, number>; width: number; height: number }[] } }
  const stickers = () => page.evaluate(() => (globalThis as unknown as Probe).__spoolmark.getStickers())
  const edit = page.getByRole('dialog', { name: 'Edit image' })

  await openStickerSettings(page, 'Settings')
  // A 16:9 crop, then a quarter turn: the box turns with the picture, so the sticker comes out 9:16.
  await page.getByRole('button', { name: 'Edit image…' }).click()
  await edit.getByRole('tab', { name: 'Crop' }).click()
  await edit.getByRole('button', { name: '16:9' }).click()
  await edit.getByRole('button', { name: /Rotate right/ }).click()
  await expect(edit.getByRole('button', { name: '9:16' })).toHaveAttribute('aria-pressed', 'true')
  // A preset sets the sliders; Save preset keeps them under a name.
  await edit.getByRole('tab', { name: 'Presets' }).click()
  await edit.getByRole('button', { name: 'Mono', exact: true }).click()
  await expect(edit.getByRole('button', { name: 'Mono', exact: true })).toHaveAttribute('aria-pressed', 'true')
  await edit.getByRole('textbox', { name: 'Preset name' }).fill('My gray')
  await edit.getByRole('button', { name: 'Save preset' }).click()
  await expect(edit.getByRole('button', { name: 'My gray', exact: true })).toBeVisible()
  await edit.getByRole('tab', { name: /^Color/ }).click()
  await expect(edit.getByRole('spinbutton', { name: /Saturation/ })).toHaveValue('-100')
  await edit.getByRole('button', { name: 'Done' }).click()
  await expect(edit).toBeHidden()
  await expect
    .poll(async () => (await stickers()).map((s) => Math.round((s.width / s.height) * 100) / 100))
    .toEqual([0.56])
  expect((await stickers())[0]!.adjust).toEqual({ saturation: -100 })

  // The saved preset is there next time; Drop color drops the color clicked.
  await page.getByRole('button', { name: 'Edit image…' }).click()
  await edit.getByRole('tab', { name: 'Presets' }).click()
  await expect(edit.getByRole('button', { name: 'My gray', exact: true })).toHaveAttribute('aria-pressed', 'true')
  await edit.getByRole('tab', { name: 'Drop color' }).click()
  await edit.getByLabel('Preview of the edited image').click({ position: { x: 4, y: 4 } })
  await edit.getByRole('button', { name: 'Everywhere' }).click()
  await expect(edit.getByText(/Drops \d+% of the image/)).toBeVisible()
  await edit.getByRole('button', { name: 'Done' }).click()
  await expect(edit).toBeHidden()
  await expect(page.locator('p.status')).toContainText('color dropped')
  expect(errors).toEqual([])
})

test('the Export window can use another slicer without changing the project', async ({ page }) => {
  const errors = watchErrors(page)
  await openApp(page)
  await loadModel(page)
  await placeSticker(page)

  await page.keyboard.press('ControlOrMeta+e')
  const dialog = page.getByRole('dialog', { name: 'Export' })
  await dialog.getByRole('button', { name: 'Prusa', exact: true }).click()
  const [download] = await Promise.all([
    page.waitForEvent('download'),
    dialog.getByRole('button', { name: 'Download 3MF for Prusa' }).click(),
  ])
  const zip = unzipSync(fs.readFileSync(await download.path()))
  expect(strFromU8(zip['3D/3dmodel.model']!)).toContain('<metadata name="Application">PrusaSlicer-')

  // The window closes, and starts on the project's slicer again.
  // Its contents go a moment before it closes, and keys wait for the close.
  await expect(page.locator('dialog[open]')).toHaveCount(0)
  await page.keyboard.press('ControlOrMeta+e')
  await expect(dialog.getByRole('button', { name: /^Download 3MF for Orca/ })).toBeVisible()
  expect(errors).toEqual([])
})

test('Snapmaker Orca 3MF lists the physical filaments and numbers mixes after them', async ({ page }) => {
  const errors = watchErrors(page)
  await openApp(page)
  await loadModel(page)
  await openPrinterSettings(page)
  await page.getByRole('button', { name: 'Snapmaker Orca', exact: true }).click()
  await closePrinterSettings(page)
  await placeSticker(page)

  const threeMf = await downloadExport(page, /^Download 3MF for Snapmaker Orca/)
  const zip = unzipSync(threeMf.bytes)
  expect(strFromU8(zip['3D/3dmodel.model']!)).toContain('<metadata name="Application">Snapmaker_Orca-')
  const settings = JSON.parse(strFromU8(zip['Metadata/project_settings.config']!)) as Record<string, unknown>
  const physical = (settings.filament_colour as string[]).length
  expect(physical).toBe(3)
  expect(settings.filament_is_mixed).toBeUndefined()
  // Mixes Snapmaker Orca numbers: enabled rows that aren't deleted.
  const rows = (settings.mixed_filament_definitions as string).split(';').filter(Boolean)
  const mixes = rows.filter((r) => r.split(',')[2] === '1' && !/,d1(,|$)/.test(r)).length
  const extruders = [
    ...strFromU8(zip['Metadata/model_settings.config']!).matchAll(/key="extruder" value="(\d+)"/g),
  ].map((m) => Number(m[1]))
  expect(extruders.length).toBeGreaterThan(1)
  for (const e of extruders) {
    expect(e).toBeGreaterThanOrEqual(1)
    expect(e).toBeLessThanOrEqual(physical + mixes)
  }
  expect(errors).toEqual([])
})

test('opening a project asks to save filaments that are not in My filaments', async ({ page }) => {
  const errors = watchErrors(page)
  await openApp(page)
  await loadModel(page)
  const saved = await saveProject(page)
  const file = test.info().outputPath('saved.spoolmark')
  fs.writeFileSync(file, saved.bytes)
  const projectInput = page.locator('input[type=file][accept^=".spoolmark"]')
  const dialog = page.getByRole('dialog', { name: 'Save your filaments first?' })

  // The starter filaments are nothing to lose: the project opens straight away.
  await projectInput.setInputFiles(file)
  await expect(page.locator('p.status')).toContainText('Loaded project')
  await expect(dialog).toHaveCount(0)

  // A renamed spool would be lost: Cancel keeps it and doesn't open the project.
  await page.getByLabel('Filament name').first().fill('Jayo Ivory')
  await page.getByLabel('Filament name').first().blur()
  await projectInput.setInputFiles(file)
  await expect(dialog).toBeVisible()
  await expect(dialog).toContainText('Jayo Ivory')
  await dialog.getByRole('button', { name: 'Cancel' }).click()
  await expect(dialog).toBeHidden()
  await expect(page.getByLabel('Filament name').first()).toHaveValue('Jayo Ivory')

  // Save to My filaments: the spool is kept there and the project opens.
  await projectInput.setInputFiles(file)
  await dialog.getByRole('button', { name: 'Save to My filaments' }).click()
  await expect(page.locator('p.status')).toContainText('Loaded project')
  await expect(page.getByLabel('Filament name').first()).toHaveValue('White')
  await menuCommand(page, 'Filaments', 'My filaments…')
  await expect(page.locator('.filament-manager tbody tr')).toHaveCount(1)

  expect(errors).toEqual([])
})

test('opening a project over stickers asks first', async ({ page }) => {
  const errors = watchErrors(page)
  await openApp(page)
  await loadModel(page)
  const saved = await saveProject(page)
  const file = test.info().outputPath('saved.spoolmark')
  fs.writeFileSync(file, saved.bytes)
  await placeSticker(page, 1)
  const projectInput = page.locator('input[type=file][accept^=".spoolmark"]')
  const dialog = page.getByRole('dialog', { name: 'Replace project?' })

  await projectInput.setInputFiles(file)
  await dialog.getByRole('button', { name: 'Cancel' }).click()
  await expect(page.locator('.sticker-list > li')).toHaveCount(1)

  await projectInput.setInputFiles(file)
  await dialog.getByRole('button', { name: 'Replace project' }).click()
  await expect(page.locator('.sticker-list > li')).toHaveCount(0)
  expect(errors).toEqual([])
})

test("picking a printer switches to its maker's slicer, and the printer stays on a slicer change", async ({
  page,
}) => {
  const errors = watchErrors(page)
  await openApp(page)
  await openPrinterSettings(page)
  const printerMenu = page.locator('#export-printer')
  // The Printer menu is a combo box: type to filter, then click the printer.
  const pick = async (search: string, label?: string) => {
    await printerMenu.click()
    await printerMenu.fill(search)
    const options = page.getByRole('listbox', { name: 'Printers' }).getByRole('option')
    await (label ? options.filter({ hasText: new RegExp(`^${label}$`) }) : options).first().click()
  }
  const slicers = page.getByRole('group', { name: 'Slicer' })
  const chip = (name: string) => slicers.getByRole('button', { name, exact: true })

  await pick('x1 carbon', 'Bambu X1 Carbon')
  await expect(chip('Bambu')).toHaveAttribute('aria-pressed', 'true')
  // Orca has an X1 Carbon preset too, so the printer stays.
  await chip('Orca').click()
  await expect(printerMenu).toHaveValue('Bambu X1 Carbon')

  await pick('snapmaker u1', 'Snapmaker U1')
  await expect(chip('Snapmaker Orca')).toHaveAttribute('aria-pressed', 'true')
  // A maker without its own slicer opens in Orca.
  await pick('creality')
  await expect(chip('Orca')).toHaveAttribute('aria-pressed', 'true')
  expect(errors).toEqual([])
})

test('drag the selected sticker to move it, and undo the move in one step', async ({ page }) => {
  const errors = watchErrors(page)
  await openApp(page)
  await loadModel(page)
  await placeSticker(page)
  const position = () =>
    page.evaluate(() =>
      (globalThis as unknown as { __spoolmark: { getStickers(): { position: number[] }[] } }).__spoolmark
        .getStickers()[0]!
        .position.join(','),
    )
  const before = await position()
  // The stamp just placed is selected: press on it and drag along the hull.
  const box = (await page.locator('canvas').first().boundingBox())!
  const y = box.y + box.height * 0.5
  await page.mouse.move(box.x + box.width * 0.45, y)
  await page.mouse.down()
  for (let i = 1; i <= 10; i++) await page.mouse.move(box.x + box.width * (0.45 + i * 0.01), y)
  await page.mouse.up()
  await expect.poll(position).not.toBe(before)
  await expect(page.locator('.sticker-list > li')).toHaveCount(1)
  await menuCommand(page, 'Edit', 'Undo')
  await expect.poll(position).toBe(before)
  expect(errors).toEqual([])
})

test('Export window estimates color changes once a sticker is placed', async ({ page }) => {
  const errors = watchErrors(page)
  await openApp(page)
  await loadModel(page)
  const estimate = page.getByTestId('change-estimate')
  const dialog = page.getByRole('dialog', { name: 'Export' })
  await menuCommand(page, 'File', 'Export')
  await expect(estimate).toContainText('None: every layer prints one filament.', { timeout: 20_000 })
  await dialog.getByRole('button', { name: 'Close', exact: true }).click()
  await placeSticker(page)
  await menuCommand(page, 'File', 'Export')
  await expect(estimate).toContainText(/About \d+ changes? · /, { timeout: 30_000 })
  const before = await estimate.locator('.change-estimate-value').textContent()
  // A slower change time scales the time, not the count.
  const seconds = estimate.getByRole('spinbutton', { name: 'Seconds per change' })
  await seconds.fill('180')
  await seconds.press('Enter')
  await expect(estimate.getByRole('button', { name: 'Reset' })).toBeVisible()
  await expect(estimate.locator('.change-estimate-value')).not.toHaveText(before ?? '')
  await dialog.screenshot({ path: 'test-results/change-estimate.png' })
  expect(errors).toEqual([])
})

test('a filament nothing prints with is tagged Not used', async ({ page }) => {
  const errors = watchErrors(page)
  await openApp(page)
  await loadModel(page)
  const rows = page.locator('.filament-list li')
  // No sticker yet: nothing is reported.
  await expect(page.locator('.filament-unused')).toHaveCount(0)

  // A black and white checker on White uses Black; the starter Red is left over.
  await placeSticker(page)
  const red = rows.filter({ has: page.locator('input[aria-label="Filament name"][value="Red"]') })
  await expect(red.locator('.filament-unused')).toHaveText('Not used')
  await expect(page.locator('.filament-unused')).toHaveCount(1)
  await expect(page.locator('.filament-unused-hint')).toContainText('1 filament is not used')

  // Removing it clears the tag.
  await red.getByRole('button', { name: 'Remove filament' }).click()
  await expect(page.locator('.filament-unused')).toHaveCount(0)
  await expect(page.locator('.filament-unused-hint')).toHaveCount(0)
  expect(errors).toEqual([])
})

test('the menu bar runs sticker commands and works from the keyboard', async ({ page }) => {
  const errors = watchErrors(page)
  await openApp(page)
  await loadModel(page)
  await placeSticker(page)
  expect(await stickerCount(page)).toBe(1)

  // Stickers › Duplicate sticker, then Undo, by the mouse.
  const edit = page.getByRole('menuitem', { name: 'Edit', exact: true })
  await page.getByRole('menuitem', { name: 'Stickers', exact: true }).click()
  await page.getByRole('menuitem', { name: /^Duplicate sticker/ }).click()
  await expect(page.getByRole('menu')).toHaveCount(0)
  expect(await stickerCount(page)).toBe(2)
  await menuCommand(page, 'Edit', 'Undo')
  expect(await stickerCount(page)).toBe(1)

  // Keyboard: ↓ opens Edit at its first item, → moves right, Esc closes it
  // without leaving anything else (Delete in a menu must not delete the sticker).
  await edit.focus()
  await page.keyboard.press('ArrowDown')
  await expect(page.getByRole('menu')).toHaveCount(1)
  await page.keyboard.press('Delete')
  expect(await stickerCount(page)).toBe(1)
  await page.keyboard.press('ArrowRight')
  await expect(page.getByRole('menu', { name: 'View' })).toBeVisible()
  await page.keyboard.press('ArrowRight')
  await expect(page.getByRole('menu', { name: 'Stickers' })).toBeVisible()
  await page.keyboard.press('Escape')
  await expect(page.getByRole('menu')).toHaveCount(0)
  await expect(page.getByRole('menuitem', { name: 'Stickers', exact: true })).toBeFocused()

  // View › Dark sets the theme; a click outside closes an open menu.
  await page.getByRole('menuitem', { name: 'View', exact: true }).click()
  await page.getByRole('menuitemradio', { name: 'Dark' }).click()
  await page.getByRole('menuitem', { name: 'View', exact: true }).click()
  await expect(page.getByRole('menuitemradio', { name: 'Dark' })).toHaveAttribute('aria-checked', 'true')
  await page.locator('.sidebar-right').click({ position: { x: 20, y: 600 } })
  await expect(page.getByRole('menu')).toHaveCount(0)

  expect(errors).toEqual([])
})

test('a font saved to the project is offered again after a reload, until removed', async ({
  page,
}) => {
  const errors = watchErrors(page)
  await openApp(page)
  await loadModel(page)
  await menuCommand(page, 'Stickers', 'Add text')
  const dialog = page.getByRole('dialog', { name: 'Add text sticker' })
  const fontSource = dialog.getByRole('combobox', { name: 'Font', exact: true })
  await dialog.getByText('Project fonts (0)').click()
  await dialog
    .getByLabel('Add project fonts')
    .setInputFiles('docs/project-format-samples/fonts/fonts/0.woff2')
  await expect(fontSource).toHaveValue('project:0')
  await dialog.getByLabel('Text', { exact: true }).fill('Hi')
  await dialog.getByRole('button', { name: 'Add', exact: true }).click()
  await expect(dialog).toBeHidden()
  await clickModel(page)

  // The autosave brings the project's fonts back.
  await waitForAutosave(page, 1)
  await page.reload()
  await expect(page.getByText(/Restored your last session.*1 sticker/)).toBeAttached()
  await menuCommand(page, 'Stickers', 'Add text')
  await fontSource.selectOption('project:0')
  await dialog.getByText('Project fonts (1)').click()
  await dialog.getByRole('button', { name: 'Remove 0' }).click()
  // A sticker uses it, so it takes a second click.
  await expect(dialog.getByRole('button', { name: 'Remove 0' })).toHaveText(/Used by stickers/)
  await dialog.getByRole('button', { name: 'Remove 0' }).click()
  await expect(dialog.getByText('Project fonts (0)')).toBeVisible()
  await expect(fontSource.locator('option[value="project:0"]')).toHaveCount(0)
  expect(errors).toEqual([])
})

test('the font name boxes offer every font, not only ones like the chosen one', async ({
  page,
}) => {
  const errors = watchErrors(page)
  const asked: string[] = []
  await page.route('https://fonts.googleapis.com/**', (route) => {
    asked.push(new URL(route.request().url()).searchParams.get('family')!)
    return route.abort()
  })
  await openApp(page)
  await loadModel(page)
  await menuCommand(page, 'Stickers', 'Add text')
  const dialog = page.getByRole('dialog', { name: 'Add text sticker' })
  const fontSource = dialog.getByRole('combobox', { name: 'Font', exact: true })

  // Suggestions are filtered by the box's text, so it is empty while in use.
  await fontSource.selectOption('system')
  const installed = dialog.getByLabel('Installed font name')
  await installed.click()
  await expect(installed).toHaveValue('')
  await expect(installed).toHaveAttribute('placeholder', 'Arial')
  await fontSource.focus()
  await expect(installed).toHaveValue('Arial')

  await fontSource.selectOption('google')
  await expect
    .poll(() => page.locator('#text-sticker-google-fonts option').count())
    .toBeGreaterThan(1800)
  await dialog.getByLabel('Google Fonts family').fill('abeezee')
  await dialog.getByRole('button', { name: 'Load' }).click()
  await expect.poll(() => asked[0]).toBe('ABeeZee:wght@400;700')
  expect(errors.filter((e) => !/Failed to load resource/.test(e))).toEqual([])
})

test('Add image and Add text at the bottom of the sticker sidebar', async ({ page }) => {
  const errors = watchErrors(page)
  await openApp(page)
  const bar = page.locator('.sticker-add-bar')
  const image = bar.getByRole('button', { name: 'Add image…' })
  const text = bar.getByRole('button', { name: 'Add text…' })
  await loadModel(page)
  await expect(image).toBeEnabled()

  const chooser = page.waitForEvent('filechooser')
  await image.click()
  await chooser

  await text.click()
  await expect(page.getByRole('dialog', { name: 'Add text sticker' })).toBeVisible()
  expect(errors).toEqual([])
})

test('Preferences can turn Google Fonts off for text stickers', async ({ page }) => {
  const errors = watchErrors(page)
  const google: string[] = []
  page.on('request', (r) => {
    if (/fonts\.(googleapis|gstatic)\.com/.test(r.url())) google.push(r.url())
  })
  await openApp(page)
  await loadModel(page)
  await menuCommand(page, 'Stickers', 'Add text')
  const fontSource = page.getByRole('combobox', { name: 'Font', exact: true })
  await expect(fontSource.locator('option[value="google"]')).toHaveCount(1)
  const textWindow = page.getByRole('dialog', { name: 'Add text sticker' })
  await textWindow.getByRole('button', { name: 'Cancel' }).click()

  await menuCommand(page, 'File', 'Preferences')
  const dialog = page.getByRole('dialog', { name: 'Preferences' })
  const allow = dialog.getByRole('checkbox', { name: 'Allow Google Fonts' })
  await expect(allow).toBeChecked()
  await allow.uncheck()
  await dialog.getByRole('button', { name: 'Done' }).click()
  await expect(dialog).toBeHidden()

  // The option is gone from the form, and the choice survives a reload.
  await menuCommand(page, 'Stickers', 'Add text')
  await expect(fontSource.locator('option')).not.toHaveCount(0)
  await expect(fontSource.locator('option[value="google"]')).toHaveCount(0)
  await page.reload()
  await menuCommand(page, 'File', 'Preferences')
  await expect(dialog.getByRole('checkbox', { name: 'Allow Google Fonts' })).not.toBeChecked()
  await dialog.getByRole('button', { name: 'Done' }).click()

  expect(google).toEqual([])
  expect(errors).toEqual([])
})

test('hiding a slicer in Preferences, and picking a printer that uses it', async ({ page }) => {
  const errors = watchErrors(page)
  await openApp(page)
  await openPrinterSettings(page)
  const printerMenu = page.locator('#export-printer')
  const pick = async (search: string, label: string) => {
    await printerMenu.click()
    await printerMenu.fill(search)
    await page
      .getByRole('listbox', { name: 'Printers' })
      .getByRole('option')
      .filter({ hasText: new RegExp(`^${label}$`) })
      .first()
      .click()
  }
  const slicers = page.getByRole('group', { name: 'Slicer' })
  const chip = (name: string) => slicers.getByRole('button', { name, exact: true })

  // Hide Bambu Studio and PrusaSlicer; their chips go.
  await closePrinterSettings(page)
  await menuCommand(page, 'File', 'Preferences')
  const prefs = page.getByRole('dialog', { name: 'Preferences' })
  await prefs.getByRole('checkbox', { name: 'Bambu Studio' }).uncheck()
  await prefs.getByRole('checkbox', { name: 'PrusaSlicer' }).uncheck()
  await prefs.getByRole('button', { name: 'Done' }).click()
  await openPrinterSettings(page)
  await expect(chip('Bambu')).toHaveCount(0)
  await expect(chip('Prusa')).toHaveCount(0)
  await expect(chip('Orca')).toHaveAttribute('aria-pressed', 'true')

  // A Bambu printer asks; keeping Orca picks the printer in Orca.
  await pick('x1 carbon', 'Bambu X1 Carbon')
  const ask = page.getByRole('dialog', { name: 'Turn on Bambu Studio?' })
  await expect(ask).toBeVisible()
  await ask.getByRole('button', { name: 'Use Orca Slicer' }).click()
  await expect(ask).toBeHidden()
  await expect(printerMenu).toHaveValue('Bambu X1 Carbon')
  await expect(chip('Orca')).toHaveAttribute('aria-pressed', 'true')
  await expect(chip('Bambu')).toHaveCount(0)

  // Cancel leaves everything as it was.
  await pick('a1 mini', 'Bambu A1 mini')
  await ask.getByRole('button', { name: 'Cancel' }).click()
  await expect(printerMenu).toHaveValue('Bambu X1 Carbon')

  // Turning it on brings the chip back and switches to it.
  await pick('a1 mini', 'Bambu A1 mini')
  await ask.getByRole('button', { name: 'Turn on Bambu Studio' }).click()
  await expect(chip('Bambu')).toHaveAttribute('aria-pressed', 'true')
  await expect(printerMenu).toHaveValue('Bambu A1 mini')
  await closePrinterSettings(page)
  await menuCommand(page, 'File', 'Preferences')
  await expect(prefs.getByRole('checkbox', { name: 'Bambu Studio' })).toBeChecked()
  await expect(prefs.getByRole('checkbox', { name: 'PrusaSlicer' })).not.toBeChecked()

  // The last slicer shown can't be hidden.
  await prefs.getByRole('checkbox', { name: 'Orca Slicer', exact: true }).uncheck()
  await prefs.getByRole('checkbox', { name: 'Snapmaker Orca' }).uncheck()
  await expect(prefs.getByRole('checkbox', { name: 'Bambu Studio' })).toBeDisabled()
  await prefs.getByRole('button', { name: 'Done' }).click()

  expect(errors).toEqual([])
})

/** Click a checkable item in the View menu. */
async function toggleView(page: Page, item: string) {
  await page.getByRole('menuitem', { name: 'View', exact: true }).click()
  await page.getByRole('menu', { name: 'View' }).getByRole('menuitemcheckbox', { name: new RegExp(`^${item}`) }).click()
}

test('View › Print preview shows the nozzle and layer height, and excludes Full color', async ({ page }) => {
  const errors = watchErrors(page)
  await openApp(page)
  await loadModel(page)
  await placeSticker(page)

  const banner = page.locator('.viewer-banner', { hasText: 'Print preview' })
  await expect(banner).toHaveCount(0)
  await toggleView(page, 'Print preview')
  await expect(banner).toContainText('mm nozzle')
  await expect(banner).toContainText('mm layers')
  expect(await stickerCount(page)).toBe(1)

  // Full color replaces it, and turning Print preview back on replaces Full color.
  await toggleView(page, 'Full color')
  await expect(banner).toHaveCount(0)
  await toggleView(page, 'Print preview')
  await expect(banner).toBeVisible()
  await toggleView(page, 'Print preview')
  await expect(banner).toHaveCount(0)

  // Standard turns either view off.
  await toggleView(page, 'Print preview')
  await toggleView(page, 'Standard')
  await expect(banner).toHaveCount(0)
  expect(errors).toEqual([])
})

test('the Printer menu saves, checks and loads printers', async ({ page }) => {
  const errors = watchErrors(page)
  await openApp(page)
  const menuItem = async (submenu: string, name: string) => {
    await page.getByRole('menuitem', { name: 'Printer', exact: true }).click()
    await page.getByRole('menuitem', { name: submenu }).click()
    return page.getByRole('menu', { name: submenu }).getByRole('menuitemcheckbox', { name })
  }
  const nozzle = page.getByRole('button', { name: /^Nozzle/ })

  await menuCommand(page, 'Printer', 'Save current')
  const save = page.getByRole('dialog', { name: 'Save current printer' })
  await save.getByRole('textbox', { name: 'Saved printer name' }).fill('Workshop')
  await save.getByRole('button', { name: 'Save' }).click()
  await expect(save).toBeHidden()
  await expect(await menuItem('Saved printers', 'Workshop')).toHaveAttribute('aria-checked', 'true')
  await page.keyboard.press('Escape')
  await page.keyboard.press('Escape')

  await (await menuItem('Nozzle size', '0.6 mm')).click()
  await expect(nozzle).toContainText('0.6 mm')
  const saved = await menuItem('Saved printers', 'Workshop')
  await expect(saved).toHaveAttribute('aria-checked', 'false')
  await saved.click()
  await expect(nozzle).toContainText('0.4 mm')

  // By keyboard: into a submenu and back out.
  await page.getByRole('menuitem', { name: 'Printer', exact: true }).press('ArrowDown')
  await page.keyboard.press('ArrowRight')
  await expect(page.getByRole('menuitemcheckbox', { name: 'Workshop' })).toBeFocused()
  await page.keyboard.press('ArrowLeft')
  await expect(page.getByRole('menuitem', { name: 'Saved printers' })).toBeFocused()
  await page.keyboard.press('Escape')

  await menuCommand(page, 'Printer', 'Create custom printer')
  const custom = page.getByRole('dialog', { name: 'Add custom printer' })
  await custom.getByRole('textbox', { name: 'Name' }).fill('Homemade')
  // Room for the three starter filaments, so nothing asks to remove any.
  await custom.getByRole('spinbutton', { name: 'Filaments' }).fill('4')
  await custom.getByRole('button', { name: 'Save' }).click()
  await expect(custom).toBeHidden()
  await expect(page.getByRole('button', { name: /^Printer Homemade/ })).toBeVisible()
  // It opens again after being saved.
  await menuCommand(page, 'Printer', 'Create custom printer')
  await custom.getByRole('button', { name: 'Cancel' }).click()
  await expect(custom).toBeHidden()

  await menuCommand(page, 'Printer', 'Select printer model')
  const model = page.getByRole('dialog', { name: 'Select printer model' })
  await model.getByRole('combobox', { name: 'Printer' }).click()
  await model.getByRole('combobox', { name: 'Printer' }).fill('x1 carbon')
  await model.getByRole('option').first().click()
  await model.getByRole('button', { name: 'Done' }).click()
  await expect(page.getByRole('button', { name: /^Slicer/ })).toContainText('Bambu Studio')

  await menuCommand(page, 'Printer', 'Layer height')
  const layer = page.getByRole('dialog', { name: 'Layer height' })
  await layer.getByRole('spinbutton', { name: 'Layer height (mm)' }).fill('0.12')
  await layer.getByRole('button', { name: 'Done' }).click()
  await expect(page.getByRole('button', { name: /^Layer height/ })).toContainText('0.12 mm')
  expect(errors).toEqual([])
})

test('File › Export… downloads the 3MF', async ({ page }) => {
  const errors = watchErrors(page)
  await openApp(page)
  await loadModel(page)
  await placeSticker(page)
  await menuCommand(page, 'File', 'Export')
  const dialog = page.getByRole('dialog', { name: 'Export' })
  await expect(dialog.getByTestId('change-estimate')).toBeVisible()
  await dialog.getByLabel('File name').fill('My boat.3mf')
  await page.screenshot({ path: test.info().outputPath('export-dialog.png') })
  const [file] = await Promise.all([
    page.waitForEvent('download'),
    dialog.getByRole('button', { name: /^Download 3MF/ }).click(),
  ])
  expect(file.suggestedFilename()).toBe('My boat.3mf')
  await expect(dialog).toBeHidden()
  await expect(page.getByRole('region', { name: 'Export result' })).toContainText('3MF for')
  expect(errors).toEqual([])
})

test('Orientation in the Model panel turns the print and goes back', async ({ page }) => {
  // Close to the time limit on CI's software-rendered browser.
  test.slow()
  const errors = watchErrors(page)
  await openApp(page)
  await loadModel(page)
  await placeSticker(page)
  const row = page.getByRole('group', { name: 'Orientation' })
  const usual = row.getByRole('button', { name: 'Default' })
  await expect(usual).toHaveAttribute('aria-pressed', 'true')
  await row.getByRole('button', { name: 'Lay Face On Bed' }).click()
  await clickModel(page)
  await expect(usual).toHaveAttribute('aria-pressed', 'false')
  await usual.click()
  await expect(usual).toHaveAttribute('aria-pressed', 'true')
  const rotation = row.getByRole('spinbutton', { name: 'Rotation (°)' })
  await rotation.fill('90')
  await rotation.press('Enter')
  await expect(rotation).toHaveValue('90')
  await row.getByRole('button', { name: 'Reset rotation' }).click()
  await expect(rotation).toHaveValue('0')
  await row.getByRole('button', { name: 'Auto' }).click()
  await expect(row.getByRole('status')).toContainText('Auto orient:', { timeout: 30_000 })
  await row.screenshot({ path: 'test-results/orientation.png' })
  await page.locator('[data-panel="model"]').screenshot({ path: 'test-results/model-panel.png' })
  expect(errors).toEqual([])
})

test('the Stickers menu adds text, groups copies and clears', async ({ page }) => {
  await openApp(page)
  await loadModel(page)
  await menuCommand(page, 'Stickers', 'Add text…')
  const add = page.getByRole('dialog', { name: 'Add text sticker' })
  await add.getByRole('textbox').first().fill('Hi')
  await add.getByRole('button', { name: 'Add', exact: true }).click()
  await expect(add).toBeHidden()
  await clickModel(page)
  await page.keyboard.press('Escape')
  await page.keyboard.press('ControlOrMeta+d')

  await menuCommand(page, 'Stickers', 'Select copies')
  await menuCommand(page, 'Stickers', 'Group')
  await expect(page.locator('.sticker-item')).toHaveCount(1)
  await expect(page.locator('.sticker-item')).toContainText('×2')
  await menuCommand(page, 'Stickers', 'Ungroup')
  await expect(page.locator('.sticker-item')).toHaveCount(2)
  await menuCommand(page, 'Stickers', 'Clear all')
  await expect(page.locator('.sticker-item')).toHaveCount(0)
})

test('Cancel puts back what a window changed', async ({ page }) => {
  const errors = watchErrors(page)
  await openApp(page)
  await loadModel(page)
  await placeSticker(page)

  // A sticker's Edit view.
  const edit = await openStickerSettings(page, 'Settings')
  const name = edit.getByRole('textbox', { name: 'Name' })
  const before = await name.inputValue()
  await name.fill('Renamed')
  await edit.getByRole('button', { name: 'Cancel' }).click()
  await expect(edit).toHaveCount(0)
  await expect(page.locator('.sticker-list > li').first()).not.toContainText('Renamed')
  const again = await openStickerSettings(page, 'Settings')
  await expect(again.getByRole('textbox', { name: 'Name' })).toHaveValue(before)
  await closeStickerSettings(page)

  // A printer window.
  const panel = page.getByRole('button', { name: /^Layer height/ })
  const height = await panel.innerText()
  await menuCommand(page, 'Printer', 'Layer height')
  const layer = page.getByRole('dialog', { name: 'Layer height' })
  await layer.getByRole('spinbutton', { name: 'Layer height (mm)' }).fill('0.12')
  await layer.getByRole('button', { name: 'Cancel' }).click()
  await expect(layer).toBeHidden()
  await expect(panel).toHaveText(height, { useInnerText: true })

  // A Filaments menu window.
  const rows = page.locator('[data-panel="filaments"] li')
  const count = await rows.count()
  await menuCommand(page, 'Filaments', 'Add filament')
  const add = page.getByRole('dialog', { name: 'Add filament' })
  await add.getByRole('textbox', { name: 'Name' }).fill('Passing through')
  await add.getByRole('button', { name: 'Add', exact: true }).click()
  await expect(rows).toHaveCount(count + 1)
  await add.getByRole('button', { name: 'Cancel' }).click()
  await expect(add).toBeHidden()
  await expect(rows).toHaveCount(count)
  expect(errors).toEqual([])
})

test('keys open the menus and run their commands', async ({ page }) => {
  await openApp(page)
  await loadModel(page)
  await placeSticker(page)
  await page.keyboard.press('Escape')

  // Alt and the letter opens a menu; Alt+H is Help, not "hide sticker".
  await page.keyboard.press('Alt+h')
  await expect(page.getByRole('menu', { name: 'Help' })).toBeVisible()
  await expect(page.getByRole('button', { name: 'Hide', exact: true })).toBeVisible()
  await page.keyboard.press('Alt+f')
  const file = page.getByRole('menu', { name: 'File' })
  await expect(file.getByRole('menuitem', { name: /^Save project (Ctrl|⌘)/ })).toContainText(/(Ctrl\+|⌘)S/)

  // A command's key works with a menu open, and closes it.
  const download = page.waitForEvent('download')
  await page.keyboard.press('ControlOrMeta+s')
  await confirmProjectName(page)
  expect((await download).suggestedFilename()).toMatch(/\.spoolmark$/)
  await expect(file).toBeHidden()

  await page.keyboard.press('t')
  await expect(page.getByRole('dialog', { name: 'Add text sticker' })).toBeVisible()
})

test('sidebars hide, stay hidden after a reload, and their dialogs still show', async ({ page }) => {
  const errors = watchErrors(page)
  await openApp(page)
  await loadModel(page)
  const left = page.locator('.sidebar-left')
  const right = page.locator('.sidebar-right')
  const viewWidth = async () => (await page.locator('.viewer').boundingBox())!.width
  const before = await viewWidth()

  await page.getByRole('button', { name: 'Hide left sidebar' }).click()
  await page.keyboard.press('2')
  await expect(left).toBeHidden()
  await expect(right).toBeHidden()
  expect(await viewWidth()).toBeGreaterThan(before + 500)

  // Choose colors lives in the hidden left sidebar and must still open.
  await page.locator('.menubar ~ input[type=file][accept^="image/png"], .menubar input[type=file][accept^="image/png"]').first().setInputFiles(CHECKER)
  await expect(page.getByRole('button', { name: 'Place sticker' })).toBeVisible()
  await page.getByRole('button', { name: 'Cancel', exact: true }).click()

  await page.reload()
  await expect(page.getByRole('button', { name: 'Show left sidebar' })).toBeVisible()
  await expect(left).toBeHidden()
  await page.keyboard.press('1')
  await expect(left).toBeVisible()
  await page.getByRole('button', { name: 'Show right sidebar' }).click()
  await expect(right).toBeVisible()
  expect(errors).toEqual([])
})

test('a model file that cannot be read leaves the open one, and says why', async ({ page }) => {
  await openApp(page)
  await loadModel(page)
  // The Benchy's repair note comes once its mesh is read: after that it can't replace the message below.
  await expect(page.getByRole('alert')).toContainText('Model repaired')
  await page.locator('.sidebar-left input[type=file][accept^=".stl"]').setInputFiles({
    name: 'download.stl',
    mimeType: 'model/stl',
    buffer: Buffer.from('<!doctype html><p>404 Not found</p>'.repeat(20)),
  })
  await expect(page.getByRole('alert')).toContainText(/Could not read download\.stl.*Kept the current model/)
  await expect(page.locator('.sidebar-left .meta', { hasText: 'benchy' })).toBeVisible()
})
