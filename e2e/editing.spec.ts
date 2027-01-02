/** Adding images and moving stickers by drop, paste, buttons and keys. */
import { expect, test, type Page } from '@playwright/test'
import fs from 'node:fs'
import { CHECKER, clickModel, loadModel, openApp, placeSticker, watchErrors, openStickerSettings, topView } from './helpers.ts'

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

test('the selected sticker is resized and rotated by its handles', async ({ page }) => {
  const errors = watchErrors(page)
  await openApp(page)
  await loadModel(page, MUG)
  await placeSticker(page)
  await page.locator('.sidebar-right .sticker-item').first().click()
  type S = { width: number; height: number; rotation: number }
  const sticker = () =>
    page.evaluate(() => {
      const [s] = (globalThis as unknown as { __spoolmark: { getStickers(): S[] } }).__spoolmark.getStickers()
      return { width: s!.width, height: s!.height, rotation: s!.rotation }
    })
  const center = async (selector: string) => {
    const box = (await page.locator(selector).boundingBox())!
    return { x: box.x + box.width / 2, y: box.y + box.height / 2 }
  }
  const drag = async (selector: string, dx: number, dy: number) => {
    const from = await center(selector)
    await page.mouse.move(from.x, from.y)
    await page.mouse.down()
    await page.mouse.move(from.x + dx, from.y + dy, { steps: 5 })
    await page.mouse.up()
    // The sticker list and test hook follow on later renders, more than one of
    // them on a busy machine: wait until the sticker stops changing.
    let last = ''
    await expect
      .poll(async () => {
        const was = last
        last = JSON.stringify(await sticker())
        return last === was
      }, { intervals: [300] })
      .toBe(true)
  }
  const start = await sticker()

  // Bottom right corner, pulled out.
  await expect(page.locator('.sticker-handle[data-corner="2"]')).toBeVisible()
  await drag('.sticker-handle[data-corner="2"]', 40, 40)
  const bigger = await sticker()
  expect(bigger.width).toBeGreaterThan(start.width)
  expect(bigger.height / bigger.width).toBeCloseTo(start.height / start.width, 1)
  expect(bigger.rotation).toBe(start.rotation)

  // The knob, pulled to the right: clockwise, so a smaller angle.
  await drag('.sticker-handle-turn', 60, 20)
  const turnedBy = (await sticker()).rotation
  expect(turnedBy).toBeLessThan(start.rotation - 0.1)

  // Each drag is one undo step.
  await page.keyboard.press('ControlOrMeta+z')
  expect(await sticker()).toEqual(bigger)
  await page.keyboard.press('ControlOrMeta+z')
  expect(await sticker()).toEqual(start)
  expect(errors).toEqual([])
})

test('several stickers are selected, aligned, grouped and changed together', async ({ page }) => {
  const errors = watchErrors(page)
  await openApp(page)
  await loadModel(page)
  await topView(page)
  await placeSticker(page, 2)
  await page.getByRole('button', { name: 'Keep separate' }).click()
  type S = { position: number[]; width: number; groupId?: string }
  const stickers = () =>
    page.evaluate(() =>
      (globalThis as unknown as { __spoolmark: { getStickers(): S[] } }).__spoolmark.getStickers(),
    )

  // Shift+click the other row: both are selected, each with its own handles.
  await page.locator('.sidebar-right .sticker-item').last().click({ modifiers: ['Shift'] })
  await expect(page.locator('.selection-panel')).toContainText('2 stickers selected')
  await expect(page.locator('.sticker-handle-turn')).toHaveCount(2)

  // One key resizes both.
  const start = await stickers()
  await page.keyboard.press(']')
  await expect.poll(async () => (await stickers()).map((s) => s.width > start[0]!.width)).toEqual([true, true])

  const before = await stickers()
  await page.getByRole('group', { name: 'Align' }).getByRole('button', { name: 'Left' }).click()
  await expect.poll(async () => JSON.stringify(await stickers())).not.toBe(JSON.stringify(before))
  await page.keyboard.press('ControlOrMeta+z')
  await expect.poll(stickers).toEqual(before)

  await page.keyboard.press('ControlOrMeta+g')
  await expect(page.locator('.group-members button')).toHaveCount(2)
  const [a, b] = await stickers()
  expect(a!.groupId).toBeTruthy()
  expect(b!.groupId).toBe(a!.groupId)

  // One member alone, then the group again.
  await page.locator('.group-members button').first().click()
  await expect(page.locator('.sticker-handle-turn')).toHaveCount(1)
  await page.keyboard.press(']')
  await expect.poll(async () => new Set((await stickers()).map((s) => s.width)).size).toBe(2)
  await page.locator('.sidebar-right .sticker-item').click()
  await expect(page.locator('.sticker-handle-turn')).toHaveCount(2)

  await page.keyboard.press('Delete')
  await expect.poll(async () => (await stickers()).length).toBe(0)
  expect(errors).toEqual([])
})
