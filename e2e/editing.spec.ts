/** Adding images and moving stickers by drop, paste, buttons and keys. */
import { expect, test, type Page } from '@playwright/test'
import fs from 'node:fs'
import { CHECKER, clickModel, loadModel, openApp, placeSticker, watchErrors, openStickerSettings } from './helpers.ts'

const MUG = 'testdata/fixtures/shapes/mug.stl'

/** Drop or paste a file, as the browser delivers it. */
async function send(page: Page, how: 'drop' | 'paste', name: string, type: string) {
  const data = fs.readFileSync(CHECKER).toString('base64')
  // A script, not a function: these specs are type-checked without the DOM.
  await page.evaluate(`(() => {
    const dt = new DataTransfer()
    const bytes = Uint8Array.from(atob('${data}'), (c) => c.charCodeAt(0))
    dt.items.add(new File([bytes], '${name}', { type: '${type}' }))
    const init = { bubbles: true, cancelable: true }
    if ('${how}' === 'paste') window.dispatchEvent(new ClipboardEvent('paste', { ...init, clipboardData: dt }))
    else document.querySelector('.app').dispatchEvent(new DragEvent('drop', { ...init, dataTransfer: dt }))
  })()`)
}

const positions = (page: Page) =>
  page.evaluate(() =>
    (globalThis as unknown as { __spoolmark: { getStickers(): { position: number[] }[] } }).__spoolmark
      .getStickers()
      .map((s) => s.position.map((v) => Math.round(v * 10) / 10)),
  )

test('a dropped image waits for a model, and other files say why not', async ({ page }) => {
  const errors = watchErrors(page)
  await openApp(page)
  await send(page, 'drop', 'checker.png', 'image/png')
  await expect(page.locator('.viewer-notice')).toContainText('Open a model first')
  await expect(page.locator('dialog[open]')).toHaveCount(0)

  await send(page, 'drop', 'notes.zip', 'application/zip')
  await expect(page.locator('.viewer-notice')).toContainText('Can’t open notes.zip')

  await loadModel(page, MUG)
  await send(page, 'paste', 'checker.png', 'image/png')
  await expect(page.getByRole('button', { name: 'Place sticker' })).toBeVisible()
  expect(errors).toEqual([])
})

test('duplicate lands beside the sticker, and it can be nudged', async ({ page }) => {
  const errors = watchErrors(page)
  await openApp(page)
  await loadModel(page, MUG)
  await placeSticker(page)
  const [start] = await positions(page)

  await page.keyboard.press('ControlOrMeta+d')
  const [, copy] = await positions(page)
  expect(Math.hypot(copy![0]! - start![0]!, copy![1]! - start![1]!)).toBeGreaterThan(5)
  await page.keyboard.press('Delete')

  await page.locator('.sidebar-right .sticker-item').filter({ has: page.getByText('Sticker 1', { exact: true }) }).click()
  await page.keyboard.press('ArrowRight')
  expect((await positions(page))[0]![0]).toBeCloseTo(start![0]! + 0.1, 1)

  expect(errors).toEqual([])
})

test('a color no mix comes close to is named before and after placing', async ({ page }) => {
  await openApp(page)
  await loadModel(page, MUG)
  // Yellow and black, with White, Black and Red loaded.
  await page.locator('.menubar ~ input[type=file][accept^="image/png"], .menubar input[type=file][accept^="image/png"]').setInputFiles(CHECKER)
  await expect(page.locator('dialog[open]').getByTestId('far-colors')).toContainText('yellow')
  await page.getByRole('button', { name: 'Cancel' }).click()
  await placeSticker(page)
  const color = await openStickerSettings(page, 'Color')
  await expect(color.getByTestId('far-colors')).toContainText('yellow')
})

test('double-clicking a sticker starts moving it', async ({ page }) => {
  const errors = watchErrors(page)
  await openApp(page)
  await loadModel(page, MUG)
  await placeSticker(page)
  const [start] = await positions(page)
  await page.keyboard.press('Escape') // deselect: an unselected sticker works too
  const cancel = page.getByRole('button', { name: 'Cancel placement' })
  await expect(cancel).toHaveCount(0)

  const box = (await page.locator('canvas').first().boundingBox())!
  const at = (fx: number) => [box.x + box.width * fx, box.y + box.height * 0.5] as const
  await page.mouse.move(...at(0.45))
  await page.mouse.dblclick(...at(0.45))
  await expect(cancel).toBeVisible()

  // Arrows nudge without ending the move.
  await page.keyboard.press('ArrowRight')
  expect((await positions(page))[0]![0]).toBeCloseTo(start![0]! + 0.1, 1)
  await expect(cancel).toBeVisible()

  // ⌘/Ctrl+arrows turn it: ← counterclockwise, Shift for 5°.
  const degrees = () =>
    page.evaluate(() => {
      const api = (globalThis as unknown as { __spoolmark: { getStickers: () => { rotation: number }[] } }).__spoolmark
      return (api.getStickers()[0]!.rotation * 180) / Math.PI
    })
  const upright = await degrees()
  await page.keyboard.press('ControlOrMeta+ArrowLeft')
  expect((await degrees()) - upright).toBeCloseTo(1, 5)
  await page.keyboard.press('ControlOrMeta+Shift+ArrowRight')
  expect((await degrees()) - upright).toBeCloseTo(-4, 5)
  await expect(cancel).toBeVisible()

  await clickModel(page, 0.55, 0.5)
  await expect(cancel).toHaveCount(0)
  const after = await positions(page)
  expect(after).toHaveLength(1)
  expect(after[0]).not.toEqual(start)
  expect(errors).toEqual([])
})
