/**
 * Every kind of sticker prints what its image shows: clear parts are left
 * out, proportions are kept and nothing is cut off. On a flat block the
 * exported volume is the image's drawn area times the raise.
 */
/// <reference lib="dom" />
import { expect, test, type Page } from '@playwright/test'
import { CLEAR_CHECKER, download, loadModel, openApp, partsOf, placeSticker, placeText, svgFile, watchErrors } from './helpers.ts'

const BLOCK = 'testdata/fixtures/models/huge_block.stl'
const AT: [number, number] = [0.5, 0.5]
const NS = 'xmlns="http://www.w3.org/2000/svg"'

type Placed = { width: number; height: number; raiseMm: number; imageDataUrl: string }

/** The placed sticker, and the share of its image that isn't clear. */
const placed = (page: Page) =>
  page.evaluate(async () => {
    const api = (globalThis as unknown as { __spoolmark: { getStickers(): Placed[] } }).__spoolmark
    const { width, height, raiseMm, imageDataUrl } = api.getStickers()[0]!
    const img = new Image()
    img.src = imageDataUrl
    await img.decode()
    const canvas = document.createElement('canvas')
    canvas.width = img.naturalWidth
    canvas.height = img.naturalHeight
    const ctx = canvas.getContext('2d')!
    ctx.drawImage(img, 0, 0)
    const { data } = ctx.getImageData(0, 0, canvas.width, canvas.height)
    let drawn = 0
    for (let i = 3; i < data.length; i += 4) if (data[i]! >= 128) drawn++
    return { width, height, raiseMm, imageAspect: img.naturalWidth / img.naturalHeight, drawn: drawn / (data.length / 4) }
  })

/** `aspect`: width over height; `drawn`: the share of the image that prints (null: whatever the image holds). */
const kinds: [string, (page: Page) => Promise<void>, { aspect?: number; drawn?: number }][] = [
  ['a see-through checkerboard', (page) => placeSticker(page, 1, { at: AT, file: CLEAR_CHECKER }), { aspect: 1, drawn: 0.5 }],
  [
    'a wide SVG',
    (page) =>
      placeSticker(page, 1, {
        at: AT,
        file: svgFile('wide', `<svg ${NS} viewBox="0 0 400 100" fill="#d00"><rect width="100" height="100"/><rect x="300" width="100" height="100"/></svg>`),
      }),
    { aspect: 4, drawn: 0.5 },
  ],
  [
    // Browsers show the first 300 x 150 units of one that states no size.
    'a tall SVG with no size, copied from a page',
    (page) => placeSticker(page, 1, { at: AT, file: svgFile('tall', '<svg fill="#d00"><rect width="200" height="150"/><rect y="450" width="200" height="150"/></svg>') }),
    { aspect: 1 / 3, drawn: 0.5 },
  ],
  ['text', (page) => placeText(page, 'Ågjy', AT), {}],
]

for (const [name, place, expected] of kinds) {
  test(`${name} prints what it shows`, async ({ page }) => {
    const errors = watchErrors(page)
    await openApp(page)
    await page.getByRole('button', { name: 'Prusa', exact: true }).click()
    await loadModel(page, BLOCK)
    await place(page)
    const sticker = await placed(page)
    expect(sticker.width / sticker.height).toBeCloseTo(sticker.imageAspect, 1)
    if (expected.aspect) expect(sticker.imageAspect / expected.aspect).toBeCloseTo(1, 1)
    if (expected.drawn) expect(sticker.drawn).toBeCloseTo(expected.drawn, 1)

    const parts = partsOf((await download(page, /^Download 3MF for/)).bytes)
    const volume = parts.slice(1).reduce((sum, p) => sum + p.volume, 0)
    const shown = sticker.width * sticker.height * sticker.drawn * sticker.raiseMm
    // Whole cells, sunk a hair into the model: thin strokes come out within a third.
    const share = volume / shown
    test.info().annotations.push({ type: 'printed share', description: share.toFixed(3) })
    expect(share, `printed ${volume.toFixed(2)} mm³ of ${shown.toFixed(2)}`).toBeGreaterThan(0.75)
    expect(share, `printed ${volume.toFixed(2)} mm³ of ${shown.toFixed(2)}`).toBeLessThan(1.35)
    expect(errors).toEqual([])
  })
}

test('text keeps its letter size when a line is added', async ({ page }) => {
  await openApp(page)
  await loadModel(page, BLOCK)
  await placeText(page, 'Spool', AT)
  const before = await placed(page)
  const form = page.locator('.text-sticker-panel').filter({ has: page.getByRole('button', { name: 'Update text' }) })
  await form.locator('textarea').fill('Spool\nmark')
  await form.getByRole('button', { name: 'Update text' }).click()
  await expect.poll(async () => (await placed(page)).height / before.height).toBeGreaterThan(1.7)
  const after = await placed(page)
  expect(after.width / before.width).toBeCloseTo(1, 2)
})
