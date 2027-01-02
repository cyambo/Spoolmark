/// <reference lib="dom" />
/** SVG and text images that a browser drawing them its own way would cut off or refuse. */
import { expect, test } from '@playwright/test'
import { clickModel, loadModel, menuCommand, openApp, openStickerSettings, watchErrors } from './helpers.ts'

test('SVGs with no namespace or size, and very long text, are drawn whole', async ({ page }) => {
  await openApp(page)
  const out = await page.evaluate(async () => {
    // A variable path: the dev server serves the module, and the e2e type check leaves it alone.
    const path = '/src/lib/stickerImageOps.ts'
    const m = (await import(/* @vite-ignore */ path)) as {
      svgToPngDataUrl(svg: string): Promise<string>
      renderTextSticker(options: { text: string }): string
    }
    const read = async (url: string) => {
      const img = new Image()
      img.src = url
      await img.decode()
      const canvas = document.createElement('canvas')
      canvas.width = img.width
      canvas.height = img.height
      const ctx = canvas.getContext('2d')!
      ctx.drawImage(img, 0, 0)
      const { data } = ctx.getImageData(0, 0, img.width, img.height)
      let drawn = 0
      for (let i = 3; i < data.length; i += 4) if (data[i]! >= 128) drawn++
      return { width: img.width, height: img.height, drawn: drawn / (data.length / 4) }
    }
    return {
      // Copied from a web page.
      bare: await read(await m.svgToPngDataUrl('<svg viewBox="0 0 10 10"><rect width="10" height="10"/></svg>')),
      // A browser would show only its first 300 x 150 units.
      tall: await read(
        await m.svgToPngDataUrl('<svg><rect width="200" height="150"/><rect y="450" width="200" height="150"/></svg>'),
      ),
      long: await read(m.renderTextSticker({ text: 'W'.repeat(600) })),
    }
  })
  expect(out.bare.drawn).toBeCloseTo(1, 2)
  expect(out.tall.height / out.tall.width).toBeCloseTo(3, 1)
  expect(out.tall.drawn).toBeCloseTo(0.5, 1)
  expect(out.long.width).toBe(8192)
  expect(out.long.drawn).toBeGreaterThan(0.1)
})

test('a text sticker keeps its letter size when a line is added', async ({ page }) => {
  const errors = watchErrors(page)
  await openApp(page)
  await loadModel(page)
  await menuCommand(page, 'Stickers', 'Add text')
  const dialog = page.getByRole('dialog', { name: 'Add text sticker' })
  await dialog.getByLabel('Text', { exact: true }).fill('Spool')
  await dialog.getByRole('button', { name: 'Add', exact: true }).click()
  await clickModel(page)
  await page.keyboard.press('Escape')
  const size = () =>
    page.evaluate(() => {
      const api = (globalThis as unknown as { __spoolmark: { getStickers(): { width: number; height: number }[] } })
        .__spoolmark
      return api.getStickers()[0]!
    })
  const before = await size()
  const settings = await openStickerSettings(page, 'Settings')
  await settings.locator('textarea').fill('Spool\nSpool')
  await settings.getByRole('button', { name: 'Update text' }).click()
  await expect.poll(async () => (await size()).height / before.height).toBeGreaterThan(1.5)
  expect((await size()).width / before.width).toBeCloseTo(1, 1)
  expect(errors).toEqual([])
})
