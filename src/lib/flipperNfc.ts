/**
 * The .nfc files a Flipper Zero saves, as tag memory (spoolTags.ts). Import…
 * opens them, and Scan tag (USB) with a Flipper reads one back over the cable
 * (flipperScanner.ts). The format is one "Key: value" per line with `#`
 * comments; only what a spool format needs is read.
 */
import type { TagDump } from './spoolTags'

const HEADER = 'Filetype: Flipper NFC device'
const CLASSIC_BLOCK = 16

export class FlipperNfcError extends Error {}

/** True when a file's first bytes are a Flipper NFC file's. */
export function isFlipperNfc(text: string): boolean {
  return text.replace(/^\uFEFF/, '').startsWith(HEADER)
}

function fields(text: string): Map<string, string> {
  const out = new Map<string, string>()
  for (const line of text.split(/\r?\n/)) {
    if (line.startsWith('#')) continue
    const i = line.indexOf(':')
    if (i > 0) out.set(line.slice(0, i).trim(), line.slice(i + 1).trim())
  }
  return out
}

/** The bytes of "04 A1 …", or null when any is missing or unread ("??"). */
function hexBytes(value: string | undefined): number[] | null {
  if (!value) return null
  const parts = value.split(/\s+/)
  if (!parts.every((p) => /^[0-9a-f]{2}$/i.test(p))) return null
  return parts.map((p) => Number.parseInt(p, 16))
}

/** The tag's ID in a Flipper NFC file of any type, or null. */
export function flipperNfcUid(text: string): Uint8Array | null {
  const bytes = isFlipperNfc(text) ? hexBytes(fields(text.replace(/^\uFEFF/, '')).get('UID')) : null
  return bytes ? Uint8Array.from(bytes) : null
}

/** The tag memory in a Flipper NFC file. Throws FlipperNfcError with a message for the user. */
export function parseFlipperNfc(text: string): TagDump {
  if (!isFlipperNfc(text)) throw new FlipperNfcError('Not a Flipper NFC file')
  const f = fields(text.replace(/^\uFEFF/, ''))
  const type = f.get('Device type') ?? ''
  const uid = Uint8Array.from(hexBytes(f.get('UID')) ?? [])

  if (type === 'NTAG/Ultralight') {
    const memory: number[] = []
    for (let page = 0; ; page++) {
      const bytes = hexBytes(f.get(`Page ${page}`))
      if (bytes?.length !== 4) break
      memory.push(...bytes)
    }
    if (memory.length < 16) throw new FlipperNfcError('This Flipper file has no page data: read the tag again')
    return { kind: 'ntag', uid, memory: Uint8Array.from(memory) }
  }

  if (type === 'Mifare Classic') {
    // Blocks the Flipper had no key for are "??": leave them zero, but the
    // ones a Bambu Lab spool is described by have to be there.
    const blocks = new Uint8Array(64 * CLASSIC_BLOCK)
    for (let i = 0; i < 64; i++) {
      const bytes = hexBytes(f.get(`Block ${i}`))
      if (bytes?.length === CLASSIC_BLOCK) blocks.set(bytes, i * CLASSIC_BLOCK)
      else if ([1, 2, 4, 5].includes(i)) {
        throw new FlipperNfcError('The Flipper couldn’t unlock this tag, so its filament data is missing from the file')
      }
    }
    return { kind: 'mifare-classic', uid, blocks }
  }

  if (type === 'SLIX' || type === 'ISO15693-3') {
    const memory = hexBytes(f.get('Data Content'))
    if (!memory) throw new FlipperNfcError('This Flipper file has no tag memory: read the tag again')
    return { kind: 'nfcv', uid, memory: Uint8Array.from(memory) }
  }

  throw new FlipperNfcError(
    type ? `A ${type} tag holds no filament data Spoolmark can read` : 'This Flipper file doesn’t say what kind of tag it holds',
  )
}
