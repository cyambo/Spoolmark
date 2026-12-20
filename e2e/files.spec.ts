/**
 * Files other tools read and write: the project format's sample files open in
 * the app as their expected.json says (docs/project-format-samples/), and My
 * filaments moves spools in and out as filament library and OpenPrintTag
 * files (docs/filament-library.md).
 */
import { expect, test, type Page } from '@playwright/test'
import { zipSync } from 'fflate'
import fs from 'node:fs'
import path from 'node:path'
import { openApp, watchErrors } from './helpers.ts'

const SAMPLES = 'docs/project-format-samples'

/** A sample folder zipped as a `.spoolmark` file, and what it should open as. */
function sample(name: string) {
  const dir = path.join(SAMPLES, name)
  const files: Record<string, Uint8Array> = {}
  const walk = (sub: string) => {
    for (const entry of fs.readdirSync(path.join(dir, sub), { withFileTypes: true })) {
      const rel = sub ? `${sub}/${entry.name}` : entry.name
      if (entry.isDirectory()) walk(rel)
      else if (rel !== 'expected.json') files[rel] = new Uint8Array(fs.readFileSync(path.join(dir, rel)))
    }
  }
  walk('')
  const expected = JSON.parse(fs.readFileSync(path.join(dir, 'expected.json'), 'utf8')) as {
    opens: boolean
    error?: string
    project?: { stickers: unknown[]; modelFile?: unknown }
  }
  return { file: { name: `${name}.spoolmark`, mimeType: 'application/vnd.spoolmark+zip', buffer: Buffer.from(zipSync(files)) }, expected }
}

/** The ids of the stickers the app holds now. */
const stickerIds = (page: Page) =>
  page.evaluate(() =>
    (globalThis as unknown as { __spoolmark: { getStickers(): { id: string }[] } }).__spoolmark
      .getStickers()
      .map((s) => s.id),
  )

test('the project format samples open as expected', async ({ page }) => {
  const errors = watchErrors(page)
  await openApp(page)
  const input = page.locator('.sidebar-left input[type=file][accept^=".spoolmark"]')
  const status = page.locator('p.status')
  // A sample's filaments may be ones the next sample would drop: don't keep them.
  const saveDialog = page.getByRole('dialog', { name: 'Save your filaments first?' })
  const skipSave = async () => {
    if (await saveDialog.isVisible()) await saveDialog.getByRole('button', { name: "Don't save" }).click()
  }
  const names = fs.readdirSync(SAMPLES, { withFileTypes: true }).filter((d) => d.isDirectory()).map((d) => d.name)
  expect(names.length).toBeGreaterThanOrEqual(10)
  for (const name of names) {
    const { file, expected } = sample(name)
    await input.setInputFiles(file)
    if (!expected.opens) {
      await expect
        .poll(async () => (await skipSave(), status.textContent()), { message: name })
        .toContain(expected.error!)
      continue
    }
    const ids = expected.project!.stickers.map((s) => (s as { id: string }).id)
    await expect.poll(async () => (await skipSave(), stickerIds(page)), { message: name }).toEqual(ids)
    await expect(status, name).toContainText(
      `${expected.project!.modelFile ? 'Loaded project' : 'Loaded project (re-upload model)'} · ${ids.length} sticker`,
    )
  }
  expect(errors).toEqual([])
})

test('My filaments exports and imports library and OpenPrintTag files', async ({ page }) => {
  const errors = watchErrors(page)
  await openApp(page)
  page.on('dialog', (d) => void d.accept())
  const panel = page.locator('[data-panel="filaments"]')
  const status = page.locator('p.status')
  await panel.getByRole('button', { name: 'My filaments (0)…' }).click()
  await panel.getByRole('button', { name: 'Save all' }).click()
  const list = panel.locator('.my-filament-list')
  await expect(list.locator('li')).toHaveCount(3)

  // Export…: the filament library file, with every spool.
  const [exported] = await Promise.all([page.waitForEvent('download'), panel.getByRole('button', { name: 'Export…' }).click()])
  expect(exported.suggestedFilename()).toBe('my-filaments.json')
  const library = JSON.parse(fs.readFileSync(await exported.path(), 'utf8')) as {
    format: string
    version: string
    filaments: { name: string; color: string }[]
  }
  expect(library.format).toBe('spoolmark-filaments')
  expect(library.version).toBe('1.0')
  expect(library.filaments.map((f) => f.name)).toEqual(['White', 'Black', 'Red'])

  // ⤓: one spool as an OpenPrintTag file, 312 bytes of NFC-V tag memory.
  const [tag] = await Promise.all([
    page.waitForEvent('download'),
    panel.getByRole('button', { name: 'Export Black as an OpenPrintTag file' }).click(),
  ])
  expect(tag.suggestedFilename()).toBe('Black.openprinttag.bin')
  const tagBytes = fs.readFileSync(await tag.path())
  expect(tagBytes.length).toBe(312)
  expect(tagBytes[0]).toBe(0xe1)

  // Remove Black, then Import… the tag brings it back.
  await panel.getByRole('button', { name: 'Remove Black from My filaments' }).click()
  await expect(list.locator('li')).toHaveCount(2)
  const importInput = panel.getByLabel('Import filaments')
  await importInput.setInputFiles({ name: 'Black.openprinttag.bin', mimeType: 'application/octet-stream', buffer: tagBytes })
  await expect(status).toContainText('Imported Black from an OpenPrintTag file into My filaments')
  await expect(list.locator('li')).toHaveCount(3)

  // A tag from the OpenPrintTag specification's tests, and a library file with a new spool.
  await importInput.setInputFiles('public/fixtures/openprinttag/spec-test-01.bin')
  await expect(status).toContainText('Imported PLA Prusa Galaxy Black from an OpenPrintTag file')
  await expect(list).toContainText('PLA Prusa Galaxy Black')
  await expect(list).toContainText('Prusament')
  const extra = { ...library, filaments: [{ name: 'Jayo Ivory', color: '#F2EAD3', td: 4.1, material: 'PLA' }] }
  await importInput.setInputFiles({
    name: 'more.json',
    mimeType: 'application/json',
    buffer: Buffer.from(JSON.stringify(extra)),
  })
  await expect(status).toContainText('Imported 1 filament into My filaments')
  await expect(list.locator('li')).toHaveCount(5)

  // Anything else says why it can't be read.
  await importInput.setInputFiles({ name: 'notes.txt', mimeType: 'text/plain', buffer: Buffer.from('hello') })
  await expect(status).toContainText('notes.txt: Not an OpenPrintTag file')

  expect(errors).toEqual([])
})

/**
 * A fake Web Serial port with a PN532 behind it and an NTAG on the reader, for
 * Scan tag…: it answers the frames src/lib/pn532.ts sends as a PN532 in its
 * serial (HSU) mode does. Runs in the page, so it is plain JavaScript.
 */
function fakeTagReader({ memory, uid }: { memory: number[]; uid: number[] }) {
  const frame = (cmd: number, data: number[]) => {
    const body = [0xd5, cmd + 1, ...data]
    const sum = body.reduce((s, b) => s + b, 0)
    return [0x00, 0x00, 0xff, body.length, (0x100 - body.length) & 0xff, ...body, (0x100 - (sum & 0xff)) & 0xff, 0x00]
  }
  const answer = (cmd: number, p: number[]): number[] => {
    if (cmd === 0x02) return [0x32, 0x01, 0x06, 0x07]
    if (cmd === 0x4a) return [0x01, 0x01, 0x00, 0x44, 0x00, uid.length, ...uid]
    if (cmd === 0x52) return [0x00]
    if (cmd === 0x40 && p[1] === 0x30) {
      const page = p[2]!
      const out = []
      for (let i = 0; i < 16; i++) out.push(memory[(page * 4 + i) % memory.length]!)
      return [0x00, ...out]
    }
    return []
  }
  let push: ((bytes: number[]) => void) | null = null
  const port = {
    readable: null as ReadableStream<Uint8Array> | null,
    writable: null as WritableStream<Uint8Array> | null,
    getInfo: () => ({ usbVendorId: 0x1a86, usbProductId: 0x7523 }),
    async open() {
      port.readable = new ReadableStream<Uint8Array>({
        start(controller) {
          push = (bytes) => controller.enqueue(new Uint8Array(bytes))
        },
      })
      port.writable = new WritableStream<Uint8Array>({
        write(chunk) {
          const b = Array.from(chunk)
          const i = b.findIndex((x, j) => x === 0x00 && b[j + 1] === 0xff && b[j + 4] === 0xd4)
          if (i < 0) return // the wake-up preamble, or an ACK
          const len = b[i + 2]!
          const cmd = b[i + 5]!
          const params = b.slice(i + 6, i + 4 + len)
          setTimeout(() => push?.([0x00, 0x00, 0xff, 0x00, 0xff, 0x00, ...frame(cmd, answer(cmd, params))]), 5)
        },
      })
    },
    async close() {
      port.readable = null
      port.writable = null
    },
  }
  Object.defineProperty(navigator, 'serial', {
    configurable: true,
    value: { requestPort: async () => port, getPorts: async () => [], addEventListener() {}, removeEventListener() {} },
  })
}

test('Scan tag (USB) reads an OpenSpool tag into the project and My filaments', async ({ page }) => {
  const errors = watchErrors(page)
  // An NTAG215 holding the OpenSpool README's example record.
  const json = Buffer.from(
    JSON.stringify({ protocol: 'openspool', version: '1.0', type: 'PETG', color_hex: '2266AA', brand: 'Generic', min_temp: '230', max_temp: '250' }),
  )
  const type = Buffer.from('application/json')
  const record = [0xd2, type.length, json.length, ...type, ...json]
  const memory = new Array<number>(135 * 4).fill(0)
  const uid = [0x04, 0xa1, 0xb2, 0xc3, 0xd4, 0xe5, 0xf6]
  memory.splice(0, 3, ...uid.slice(0, 3))
  memory.splice(4, 4, ...uid.slice(3))
  memory.splice(12, 4, 0xe1, 0x10, 0x3f, 0x00)
  memory.splice(16, record.length + 3, 0x03, record.length, ...record, 0xfe)
  await page.addInitScript(fakeTagReader, { memory, uid })
  // The scan buttons show with the tag reader turned on in Preferences.
  await page.addInitScript(() => localStorage.setItem('spoolmark-tag-reader', 'on'))
  await openApp(page)
  const panel = page.locator('[data-panel="filaments"]')
  const status = page.locator('p.status')
  await panel.getByRole('button', { name: 'Scan tag (USB)' }).click()

  const dialog = page.getByRole('dialog', { name: 'Scanned filament' })
  await expect(dialog).toBeVisible()
  await expect(dialog).toContainText('From an OpenSpool tag')
  await expect(dialog.getByLabel('Name')).toHaveValue('Generic PETG #2266AA')
  await expect(dialog.getByLabel('Material')).toHaveValue('PETG')
  await expect(dialog.getByLabel('Brand')).toHaveValue('Generic')
  await expect(dialog.getByLabel('Save to My filaments')).toBeChecked()
  await dialog.getByLabel('Name').fill('Generic PETG Blue')
  await dialog.getByLabel('TD').fill('2.5')
  await dialog.getByRole('button', { name: 'Add filament' }).click()
  await expect(dialog).toBeHidden()
  await expect(status).toContainText('Added Generic PETG Blue and saved it to My filaments')

  // In the project's filaments, and saved in My filaments.
  await expect(panel.getByRole('textbox', { name: 'Filament name' }).last()).toHaveValue('Generic PETG Blue')
  await panel.getByRole('button', { name: 'My filaments (1)…' }).click()
  const list = panel.locator('.my-filament-list')
  await expect(list).toContainText('Generic PETG Blue')
  await expect(list).toContainText('#2266AA · TD 2.5 · PETG · Generic')
  expect(errors).toEqual([])
})
