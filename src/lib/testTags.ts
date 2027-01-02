/**
 * Test helpers for tag scanning: a simulated PN532 with a tag on it, and
 * builders for the tag memory each spool format writes. No hardware is
 * needed: the simulated chip answers the frames pn532.ts sends the way the
 * PN532 User Manual says a real one does.
 */
import { bambuSectorKeys } from './bambuTag'
import { CMD, responseFrame, type ByteLink } from './pn532'

export type SimTag =
  | { kind: 'ntag'; uid: Uint8Array; memory: Uint8Array }
  /** MIFARE Classic 1K: 64 blocks; sector trailers hold the A keys. */
  | { kind: 'mifare-classic'; uid: Uint8Array; blocks: Uint8Array }

export interface SimOptions {
  /** Polls that find nothing before the tag appears. */
  emptyPolls?: number
  /** Answer nothing at all, like a port with another device on it. */
  silent?: boolean
  /** Send these bytes in place of every answer. */
  garbage?: Uint8Array
  /** Split every answer into chunks of this many bytes. */
  chunk?: number
}

/** The command in a frame from the host (TFI D4); FrameParser in pn532.ts reads the chip's. */
function hostFrame(bytes: Uint8Array): { cmd: number; params: number[] } | null {
  for (let i = 0; i + 6 < bytes.length; i++) {
    if (bytes[i] !== 0x00 || bytes[i + 1] !== 0xff) continue
    const len = bytes[i + 2]!
    if (len === 0 || ((len + bytes[i + 3]!) & 0xff) !== 0) continue
    const body = Array.from(bytes.subarray(i + 4, i + 4 + len))
    if (body[0] !== 0xd4) continue
    return { cmd: body[1]!, params: body.slice(2) }
  }
  return null
}

const ACK = [0x00, 0x00, 0xff, 0x00, 0xff, 0x00]

export class SimulatedPn532 implements ByteLink {
  /** Every command code the host sent, in order. */
  readonly commands: number[] = []
  private out: Uint8Array[] = []
  private polls = 0
  private authSector = -1
  private awake = false

  tag: SimTag | null
  private options: SimOptions

  constructor(tag: SimTag | null, options: SimOptions = {}) {
    this.tag = tag
    this.options = options
  }

  private send(bytes: ArrayLike<number>) {
    const all = Uint8Array.from(bytes as ArrayLike<number>)
    const n = this.options.chunk ?? all.length
    for (let i = 0; i < all.length; i += n) this.out.push(all.slice(i, i + n))
  }

  async write(bytes: Uint8Array): Promise<void> {
    if (this.options.silent) return
    if (this.options.garbage) {
      this.send(this.options.garbage)
      return
    }
    if (bytes[0] === 0x55) {
      this.awake = true
      return
    }
    const frame = hostFrame(bytes)
    if (!frame) return // the host's ACK (abort), or noise
    this.commands.push(frame.cmd)
    this.send(ACK)
    const answer = await this.answer(frame.cmd, frame.params)
    this.send(responseFrame(frame.cmd, answer))
  }

  async read(deadlineMs: number): Promise<Uint8Array | null> {
    // Bytes from a serial port arrive in a later task, so timers (a cancel) get to run.
    await new Promise((r) => setTimeout(r, 0))
    const next = this.out.shift()
    if (next) return next
    // Nothing to say: wait out the deadline, as a quiet serial port does.
    const wait = Math.max(0, Math.min(deadlineMs - Date.now(), 20))
    await new Promise((r) => setTimeout(r, wait))
    return this.out.shift() ?? null
  }

  private async answer(cmd: number, p: number[]): Promise<number[]> {
    switch (cmd) {
      case CMD.samConfiguration:
        if (!this.awake) throw new Error('SAMConfiguration before the wake-up preamble')
        return []
      case CMD.getFirmwareVersion:
        return [0x32, 0x01, 0x06, 0x07]
      case CMD.rfConfiguration:
      case CMD.inRelease:
        this.authSector = -1
        return cmd === CMD.inRelease ? [0x00] : []
      case CMD.inListPassiveTarget: {
        const tag = this.tag
        if (!tag || this.polls++ < (this.options.emptyPolls ?? 0)) return [0x00]
        const sak = tag.kind === 'ntag' ? 0x00 : 0x08
        const atqa = tag.kind === 'ntag' ? [0x00, 0x44] : [0x00, 0x04]
        return [0x01, 0x01, ...atqa, sak, tag.uid.length, ...tag.uid]
      }
      case CMD.inDataExchange:
        return this.exchange(p.slice(1))
      default:
        return []
    }
  }

  private async exchange(d: number[]): Promise<number[]> {
    const tag = this.tag
    // Status 0x01: timeout, the tag didn't answer.
    if (!tag) return [0x01]
    if (tag.kind === 'ntag') {
      if (d[0] !== 0x30) return [0x27]
      const page = d[1]!
      const pages = tag.memory.length / 4
      if (page >= pages) return [0x01]
      // READ wraps round to page 0 past the end, as an NTAG does.
      const out: number[] = []
      for (let i = 0; i < 16; i++) out.push(tag.memory[(page * 4 + i) % tag.memory.length]!)
      return [0x00, ...out]
    }
    if (d[0] === 0x60) {
      const block = d[1]!
      const sector = Math.floor(block / 4)
      const trailer = tag.blocks.subarray((sector * 4 + 3) * 16, (sector * 4 + 3) * 16 + 6)
      const key = d.slice(2, 8)
      const uid = d.slice(8, 12)
      const uidOk = uid.every((b, i) => b === tag.uid[tag.uid.length - 4 + i])
      if (!uidOk || !key.every((b, i) => b === trailer[i])) {
        this.authSector = -1
        return [0x14] // authentication error
      }
      this.authSector = sector
      return [0x00]
    }
    if (d[0] === 0x30) {
      const block = d[1]!
      if (Math.floor(block / 4) !== this.authSector) return [0x14]
      return [0x00, ...tag.blocks.subarray(block * 16, block * 16 + 16)]
    }
    return [0x27]
  }
}

// ---------------------------------------------------------------------------
// A simulated Flipper Zero

export interface FlipperSimOptions {
  /** What `dump` saves: the text of the .nfc file for the tag held to it. */
  nfcFile?: string
  /** `dump` runs that find no tag first. */
  emptyDumps?: number
  /** A locked MIFARE Classic tag held to it, read only with its keys cached. */
  locked?: { uid: Uint8Array; blocks: Uint8Array }
  noSdCard?: boolean
  nfcAppRunning?: boolean
  /** Firmware from before the nfc commands. */
  noNfcCommand?: boolean
  /** Another device on the port: it never answers. */
  silent?: boolean
}

/**
 * The Flipper's command line as flipperScanner.ts uses it: it echoes each
 * command, prints what the firmware prints, then the prompt.
 */
export class SimulatedFlipper implements ByteLink {
  /** Every command line the host sent. */
  readonly commands: string[] = []
  readonly files = new Map<string, string>()
  private out: Uint8Array[] = []
  private nfc = false
  private dumps = 0
  /** The file `write_chunk` is filling, until it has its bytes. */
  private writing: { path: string; left: number } | null = null
  private readonly options: FlipperSimOptions

  constructor(options: FlipperSimOptions = {}) {
    this.options = options
    if (!options.silent) this.say('\x1b[33mWelcome to Flipper Zero Command Line Interface!\x1b[0m\r\n\r\n>: ')
  }

  /** In USB-sized pieces, as the serial port delivers it. */
  private say(text: string) {
    const bytes = new TextEncoder().encode(text)
    for (let i = 0; i < bytes.length; i += 64) this.out.push(bytes.slice(i, i + 64))
  }

  private get prompt() {
    return this.nfc ? '\r\n[\x1b[32mnfc\x1b[0m]>: ' : '\r\n>: '
  }

  async write(bytes: Uint8Array): Promise<void> {
    if (this.options.silent) return
    if (this.writing) {
      const { path, left } = this.writing
      this.files.set(path, (this.files.get(path) ?? '') + new TextDecoder().decode(bytes))
      this.writing = left > bytes.length ? { path, left: left - bytes.length } : null
      if (!this.writing) this.say(this.prompt)
      return
    }
    const line = new TextDecoder().decode(bytes).replace(/\r$/, '')
    if (line) this.commands.push(line)
    const write = /^storage write_chunk (\S+) (\d+)$/.exec(line)
    if (write && !this.nfc) {
      this.writing = { path: write[1]!, left: Number(write[2]) }
      this.say(`${line}\r\nReady\r\n`)
      return
    }
    const reply = this.reply(line)
    this.say(`${line}\r\n${reply}${this.prompt}`)
  }

  private reply(line: string): string {
    if (!line) return ''
    if (this.nfc) {
      if (line === 'exit') {
        this.nfc = false
        return ''
      }
      const dump = /^dump (?:-p (\S+) )?-f (\S+) -t \d+$/.exec(line)
      if (!dump) return 'could not find command'
      const [, protocol, path] = dump
      if (this.options.noSdCard) return "\x1b[31mPath '/ext/nfc' doesn't exist\r\n\x1b[0m"
      if (this.dumps++ < (this.options.emptyDumps ?? 0)) return '\x1b[31mError: timeout\r\n\x1b[0m'
      const locked = this.options.locked
      let file = this.options.nfcFile
      if (locked) {
        file = protocol === '14_3a' ? flipperNfcFile('ISO14443-3A', locked.uid, []) : this.unlock(locked)
        if (!file) return 'Dumping as "Mifare Classic"\r\n\x1b[31mError: failed to read\r\n\x1b[0m'
      }
      if (!file) return '\x1b[31mError: timeout\r\n\x1b[0m'
      this.files.set(path!, file)
      return `Dumping as "${protocol ?? 'NTAG/Ultralight'}"\r\nDump saved to '${path}'\r\n`
    }
    if (line === 'nfc') {
      if (this.options.noNfcCommand) return 'could not find command `nfc`, try `help`'
      if (this.options.nfcAppRunning) return 'NFC app is running, unable to run NFC CLI at the same time!\r\n'
      this.nfc = true
      return 'Welcome to NFC Command Line Interface!\r\n'
    }
    const [, sub, path, to] = /^storage (\w+) (\S+)(?: (\S+))?$/.exec(line) ?? []
    if (sub === 'read') {
      const text = this.files.get(path!)
      return text === undefined ? 'Storage error: file/dir not exist\r\n' : `Size: ${text.length}\r\n${text}\r\n`
    }
    if (sub === 'stat') {
      const text = this.files.get(path!)
      return text === undefined ? 'Storage error: file/dir not exist\r\n' : `File, size: ${text.length}b\r\n`
    }
    if (sub === 'rename' && this.files.has(path!)) {
      this.files.set(to!, this.files.get(path!)!)
      this.files.delete(path!)
    }
    if (sub === 'remove') this.files.delete(path!)
    return ''
  }

  /** What `dump` saves of a locked tag: the blocks whose sector's cached key is right. */
  private unlock({ uid, blocks }: { uid: Uint8Array; blocks: Uint8Array }): string | undefined {
    const cache = this.files.get(`/ext/nfc/.cache/${hexLine(uid).replaceAll(' ', '')}.keys`)
    if (!cache?.startsWith('Filetype: Flipper NFC keys')) return undefined
    const lines = Array.from({ length: blocks.length / 16 }, (_, i) => {
      const sector = Math.floor(i / 4)
      const key = hexLine(blocks.subarray((sector * 4 + 3) * 16, (sector * 4 + 3) * 16 + 6))
      const open = cache.includes(`Key A sector ${sector}: ${key}`)
      return `Block ${i}: ${open ? hexLine(blocks.subarray(i * 16, i * 16 + 16)) : '?? '.repeat(16).trim()}`
    })
    return flipperNfcFile('Mifare Classic', uid, ['Mifare Classic type: 1K', 'Data format version: 2', ...lines])
  }

  async read(deadlineMs: number): Promise<Uint8Array | null> {
    await new Promise((r) => setTimeout(r, 0))
    const next = this.out.shift()
    if (next) return next
    await new Promise((r) => setTimeout(r, Math.max(0, Math.min(deadlineMs - Date.now(), 20))))
    return this.out.shift() ?? null
  }
}

const hexLine = (bytes: ArrayLike<number>) =>
  Array.from(bytes, (b) => b.toString(16).padStart(2, '0').toUpperCase()).join(' ')

/** A .nfc file as the Flipper saves it: the header, the UID, then the type's lines. */
export function flipperNfcFile(deviceType: string, uid: Uint8Array, lines: string[]): string {
  return [
    'Filetype: Flipper NFC device',
    'Version: 4',
    '# Device type can be ISO14443-3A, NTAG/Ultralight, Mifare Classic, ISO15693-3, SLIX',
    `Device type: ${deviceType}`,
    '# UID is common for all formats',
    `UID: ${hexLine(uid)}`,
    ...lines,
    '',
  ].join('\n')
}

export function flipperNtagFile(memory: Uint8Array, uid = ntagUid()): string {
  const pages = memory.length / 4
  return flipperNfcFile('NTAG/Ultralight', uid, [
    'Data format version: 2',
    'NTAG/Ultralight type: NTAG215',
    `Pages total: ${pages}`,
    `Pages read: ${pages}`,
    ...Array.from({ length: pages }, (_, i) => `Page ${i}: ${hexLine(memory.subarray(i * 4, i * 4 + 4))}`),
  ])
}

export function flipperClassicFile(blocks: Uint8Array, uid: Uint8Array): string {
  return flipperNfcFile('Mifare Classic', uid, [
    'Mifare Classic type: 1K',
    'Data format version: 2',
    ...Array.from({ length: blocks.length / 16 }, (_, i) => `Block ${i}: ${hexLine(blocks.subarray(i * 16, i * 16 + 16))}`),
  ])
}

export function flipperSlixFile(memory: Uint8Array): string {
  const uid = Uint8Array.from([0xe0, 0x04, 0x01, 0x08, 0x11, 0x22, 0x33, 0x44])
  return flipperNfcFile('SLIX', uid, [
    '# ISO15693-3 specific data',
    `Block Count: ${memory.length / 4}`,
    'Block Size: 04',
    `Data Content: ${hexLine(memory)}`,
  ])
}

// ---------------------------------------------------------------------------
// Tag memory builders

/** One NDEF record (short record when the payload fits a byte). */
export function ndefRecord(tnf: number, type: string, payload: Uint8Array, flags = 0xc0): Uint8Array {
  const t = new TextEncoder().encode(type)
  const short = payload.length <= 255
  const header = short
    ? [flags | 0x10 | tnf, t.length, payload.length]
    : [flags | tnf, t.length, payload.length >>> 24, (payload.length >> 16) & 0xff, (payload.length >> 8) & 0xff, payload.length & 0xff]
  return Uint8Array.from([...header, ...t, ...payload])
}

/**
 * An NTAG21x's memory (NTAG215 by default: 135 pages) holding an NDEF
 * message, as phone apps write OpenSpool tags.
 */
export function ntagWithNdef(message: Uint8Array, uid = ntagUid(), dataBytes = 504): Uint8Array {
  const pages = 4 + dataBytes / 4 + 2
  const memory = new Uint8Array(pages * 4)
  memory.set(uid.subarray(0, 3), 0)
  memory.set(uid.subarray(3, 7), 4)
  memory.set([0xe1, 0x10, dataBytes / 8, 0x00], 12)
  const tlv = message.length < 0xff ? [0x03, message.length] : [0x03, 0xff, message.length >> 8, message.length & 0xff]
  memory.set([...tlv, ...message, 0xfe], 16)
  return memory
}

/** An NTAG213 (45 pages) holding a TigerTag record from page 4. */
export function ntagWithRecord(record: Uint8Array, uid = ntagUid()): Uint8Array {
  const memory = new Uint8Array(45 * 4)
  memory.set(uid.subarray(0, 3), 0)
  memory.set(uid.subarray(3, 7), 4)
  memory.set([0xe1, 0x10, 0x12, 0x00], 12)
  memory.set(record, 16)
  return memory
}

export function ntagUid(): Uint8Array {
  return Uint8Array.from([0x04, 0xa1, 0xb2, 0xc3, 0xd4, 0xe5, 0xf6])
}

export interface TigerTagFields {
  id?: number
  productId?: number
  materialId: number
  aspect1?: number
  aspect2?: number
  type?: number
  diameter?: number
  brandId: number
  rgba: number
  color2?: number
  color3?: number
  td10?: number
  message?: string
}

/** A TigerTag record (the 144 bytes from page 4), laid out as the spec's §2 table. */
export function tigerTagRecord(f: TigerTagFields): Uint8Array {
  const b = new Uint8Array(144)
  const v = new DataView(b.buffer)
  v.setUint32(0, f.id ?? 0x5bf59264)
  v.setUint32(4, f.productId ?? 0xffffffff)
  v.setUint16(8, f.materialId)
  b[10] = f.aspect1 ?? 0
  b[11] = f.aspect2 ?? 0
  b[12] = f.type ?? 0x8e
  b[13] = f.diameter ?? 0x38
  v.setUint16(14, f.brandId)
  v.setUint32(16, f.rgba)
  v.setUint32(20, (1000 << 8) | 0x15) // 1000 g
  v.setUint16(24, 195)
  v.setUint16(26, 230)
  if (f.color2 !== undefined) v.setUint32(36, f.color2 << 8)
  if (f.color3 !== undefined) v.setUint32(40, f.color3 << 8)
  v.setUint16(44, f.td10 ?? 0)
  b.set(new TextEncoder().encode(f.message ?? '').subarray(0, 28), 48)
  return b
}

export interface BambuFields {
  variantId?: string
  materialId?: string
  filamentType?: string
  detailedType?: string
  rgba: number
  secondAbgr?: number
}

const ascii = (s: string, n: number) => {
  const out = new Uint8Array(n)
  out.set(new TextEncoder().encode(s).subarray(0, n))
  return out
}

/**
 * A Bambu Lab tag's 64 blocks for a UID, laid out as BambuLabRfid.md says,
 * with the sector trailers holding the keys the UID derives (access bits
 * 87 87 87 69, B key zero).
 */
export async function bambuTagBlocks(uid: Uint8Array, f: BambuFields): Promise<Uint8Array> {
  const blocks = new Uint8Array(64 * 16)
  const at = (i: number) => i * 16
  blocks.set(uid.subarray(0, 4), 0)
  blocks.set(ascii(f.variantId ?? 'A00-K0', 8), at(1))
  blocks.set(ascii(f.materialId ?? 'GFA00', 8), at(1) + 8)
  blocks.set(ascii(f.filamentType ?? 'PLA', 16), at(2))
  blocks.set(ascii(f.detailedType ?? 'PLA Basic', 16), at(4))
  const v5 = new DataView(blocks.buffer, at(5), 16)
  v5.setUint32(0, f.rgba)
  v5.setUint16(4, 1000, true)
  v5.setFloat32(8, 1.75, true)
  const v6 = new DataView(blocks.buffer, at(6), 16)
  v6.setUint16(0, 55, true)
  v6.setUint16(2, 8, true)
  v6.setUint16(8, 230, true)
  v6.setUint16(10, 190, true)
  if (f.secondAbgr !== undefined) {
    const v16 = new DataView(blocks.buffer, at(16), 16)
    v16.setUint16(0, 2, true)
    v16.setUint16(2, 2, true)
    v16.setUint32(4, f.secondAbgr)
  }
  const keys = await bambuSectorKeys(uid)
  for (let s = 0; s < 16; s++) {
    blocks.set([...keys[s]!, 0x87, 0x87, 0x87, 0x69, 0, 0, 0, 0, 0, 0], at(s * 4 + 3))
  }
  return blocks
}
