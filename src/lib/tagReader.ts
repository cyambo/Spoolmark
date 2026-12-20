/**
 * Reading a spool's tag through a PN532: wait for a tag, then copy the
 * memory a filament format needs into a TagDump (spoolTags.ts says what it
 * holds). It talks to the chip through pn532.ts only, so the tests run it
 * against a simulated reader and tag.
 */
import { BAMBU_SECTORS, BLOCK_SIZE, bambuSectorKeys } from './bambuTag'
import { Pn532, Pn532AbortError, Pn532StatusError, type TagTarget } from './pn532'
import type { TagDump } from './spoolTags'

/** NTAG / Ultralight READ: 16 bytes, four pages from the one given. */
const NTAG_READ = 0x30
/** MIFARE Classic: authenticate a block's sector with its A key. */
const MIFARE_AUTH_A = 0x60
const MIFARE_READ = 0x30

/** Pages a TigerTag needs (its record runs to page 0x27). */
const TIGERTAG_PAGES = 0x28
/** NTAG216, the largest NTAG21x, has 231 pages. */
const MAX_PAGES = 231

export class UnsupportedTagError extends Error {}

/** How the chip calls the tag: SAK 0x08 / 0x18 is MIFARE Classic, 0x00 a Type 2 tag. */
export function tagKind(target: Pick<TagTarget, 'sak'>): 'ntag' | 'mifare-classic' | 'other' {
  const sak = target.sak & 0x7f
  if (sak === 0x00) return 'ntag'
  if (sak === 0x08 || sak === 0x18 || sak === 0x09 || sak === 0x01) return 'mifare-classic'
  return 'other'
}

/**
 * A Type 2 tag's pages from page 0: as many as its capability container says
 * it holds, and at least the pages a TigerTag uses. A read past the tag's end
 * (an Ultralight is smaller) ends the dump there.
 */
export async function readNtag(chip: Pn532, target: TagTarget): Promise<TagDump> {
  const head = await chip.exchange(target.tg, [NTAG_READ, 0])
  if (head.length < 16) throw new Error('The tag sent a short answer')
  // CC byte 2 is the data area's size in 8-byte units; pages are 4 bytes.
  const dataPages = head[12] === 0xe1 ? head[14]! * 2 : 0
  const pages = Math.min(MAX_PAGES, Math.max(TIGERTAG_PAGES, 4 + dataPages))
  const memory = new Uint8Array(pages * 4)
  memory.set(head.subarray(0, 16), 0)
  let read = 4
  for (let page = 4; page < pages; page += 4) {
    let chunk: Uint8Array
    try {
      chunk = await chip.exchange(target.tg, [NTAG_READ, page])
    } catch (err) {
      if (err instanceof Pn532StatusError) break
      throw err
    }
    memory.set(chunk.subarray(0, Math.min(16, (pages - page) * 4)), page * 4)
    read = Math.min(pages, page + 4)
  }
  return { kind: 'ntag', uid: target.uid, memory: memory.slice(0, read * 4) }
}

/**
 * A Bambu Lab tag's first sectors, unlocked with the keys its UID gives.
 * Throws UnsupportedTagError when sector 0 won't open: another kind of
 * MIFARE Classic tag.
 */
export async function readBambu(chip: Pn532, target: TagTarget): Promise<TagDump> {
  const keys = await bambuSectorKeys(target.uid)
  // Authentication takes the UID's last four bytes (all of a 4-byte UID).
  const uid4 = Array.from(target.uid.subarray(Math.max(0, target.uid.length - 4)))
  const blocks = new Uint8Array(BAMBU_SECTORS * 4 * BLOCK_SIZE)
  for (let sector = 0; sector < BAMBU_SECTORS; sector++) {
    const first = sector * 4
    try {
      await chip.exchange(target.tg, [MIFARE_AUTH_A, first, ...keys[sector]!, ...uid4])
    } catch (err) {
      if (err instanceof Pn532StatusError) {
        throw new UnsupportedTagError(
          sector === 0
            ? 'This MIFARE Classic tag isn’t a Bambu Lab spool tag (its keys don’t match)'
            : 'The Bambu Lab tag stopped answering. Hold it still on the reader and scan again.',
        )
      }
      throw err
    }
    // Blocks 0–2 of each sector; block 3 is the sector's keys and access bits.
    for (let b = 0; b < 3; b++) {
      const data = await chip.exchange(target.tg, [MIFARE_READ, first + b])
      blocks.set(data.subarray(0, BLOCK_SIZE), (first + b) * BLOCK_SIZE)
    }
  }
  return { kind: 'mifare-classic', uid: target.uid, blocks }
}

export interface ReadTagOptions {
  /** Give up after this long without a tag (ms). */
  timeoutMs?: number
  signal?: AbortSignal
  onStatus?: (message: string) => void
}

/**
 * Get the reader ready, wait for a tag and read it. Throws NotPn532Error
 * (pn532.ts) when the port isn't a PN532, UnsupportedTagError for a tag no
 * spool format uses, and an AbortError on cancel.
 */
export async function readSpoolTag(chip: Pn532, options: ReadTagOptions = {}): Promise<TagDump> {
  const { timeoutMs = 60000, signal, onStatus } = options
  await chip.wake()
  await chip.firmwareVersion()
  // Look for about a second per InListPassiveTarget, so a cancel gets through.
  await chip.setPassiveRetries(0x10)
  onStatus?.('Hold the spool’s tag flat on the reader…')
  const deadline = Date.now() + timeoutMs
  while (Date.now() < deadline) {
    if (signal?.aborted) throw new Pn532AbortError()
    const target = await chip.findTag()
    if (!target) continue
    const kind = tagKind(target)
    onStatus?.('Reading the tag… keep it on the reader')
    try {
      if (kind === 'ntag') return await readNtag(chip, target)
      if (kind === 'mifare-classic') return await readBambu(chip, target)
      throw new UnsupportedTagError(
        'This tag isn’t one a spool format uses (Spoolmark reads NTAG and Bambu Lab MIFARE Classic tags)',
      )
    } finally {
      await chip.release(target.tg)
    }
  }
  throw new Error('No tag found. Hold the spool’s tag flat on the reader and scan again.')
}
