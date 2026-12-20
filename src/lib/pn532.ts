/**
 * The NXP PN532 NFC chip over its serial (HSU) interface, as cheap "PN532
 * USB" boards expose it through a USB-serial chip (CH340, CP2102…). The tag
 * scanner (tagScanner.ts) drives it over Web Serial; this module only knows
 * frames and commands, so it runs against a simulated chip in the tests.
 *
 * The protocol is the PN532 User Manual's (UM0701-02, §6.2): every command
 * is a normal information frame `00 00 FF LEN LCS D4 CMD … DCS 00`, the chip
 * answers with an ACK frame `00 00 FF 00 FF 00` and then a response frame
 * whose TFI is D5 and whose command code is the command's plus one.
 */

/** A byte stream to the chip: Web Serial in the app, a fake chip in tests. */
export interface ByteLink {
  write(bytes: Uint8Array): Promise<void>
  /** The next bytes that arrive, or null once `deadlineMs` (a Date.now() time) passes. */
  read(deadlineMs: number): Promise<Uint8Array | null>
}

/** Command codes (UM0701-02 §7). */
export const CMD = {
  getFirmwareVersion: 0x02,
  samConfiguration: 0x14,
  rfConfiguration: 0x32,
  inDataExchange: 0x40,
  inListPassiveTarget: 0x4a,
  inRelease: 0x52,
} as const

const TFI_HOST = 0xd4
const TFI_CHIP = 0xd5
const TFI_ERROR = 0x7f

export const ACK_FRAME = Uint8Array.from([0x00, 0x00, 0xff, 0x00, 0xff, 0x00])

/** A normal information frame carrying `cmd` and its parameters from the host. */
export function commandFrame(cmd: number, params: ArrayLike<number> = []): Uint8Array {
  const body = [TFI_HOST, cmd, ...Array.from(params)]
  if (body.length > 254) throw new Error('PN532 command too long')
  const sum = body.reduce((s, b) => s + b, 0)
  return Uint8Array.from([0x00, 0x00, 0xff, body.length, (0x100 - body.length) & 0xff, ...body, (0x100 - (sum & 0xff)) & 0xff, 0x00])
}

/** A response frame from the chip (used by the simulated chip in tests). */
export function responseFrame(cmd: number, data: ArrayLike<number> = []): Uint8Array {
  const body = [TFI_CHIP, cmd + 1, ...Array.from(data)]
  const sum = body.reduce((s, b) => s + b, 0)
  return Uint8Array.from([0x00, 0x00, 0xff, body.length, (0x100 - body.length) & 0xff, ...body, (0x100 - (sum & 0xff)) & 0xff, 0x00])
}

export type Pn532Frame =
  | { type: 'ack' }
  | { type: 'nack' }
  /** The chip's syntax error frame: it didn't understand the last command. */
  | { type: 'error' }
  /** A response: its command code and the data after it. */
  | { type: 'response'; cmd: number; data: Uint8Array }

/**
 * Splits the bytes from the chip into frames. Noise before a start code, and
 * frames whose checksums fail, are skipped, as the manual tells a host to.
 */
export class FrameParser {
  private buf: number[] = []

  push(bytes: ArrayLike<number>) {
    for (let i = 0; i < bytes.length; i++) this.buf.push(bytes[i]!)
  }

  next(): Pn532Frame | null {
    while (true) {
      // A frame starts with 00 FF (the preamble's 00 before it is optional).
      let start = -1
      for (let i = 0; i + 1 < this.buf.length; i++) {
        if (this.buf[i] === 0x00 && this.buf[i + 1] === 0xff) {
          start = i
          break
        }
      }
      if (start < 0) {
        // Keep a trailing 00: it may be the start of the next start code.
        this.buf = this.buf.length && this.buf[this.buf.length - 1] === 0x00 ? [0x00] : []
        return null
      }
      const b = this.buf
      const at = start + 2
      if (b.length < at + 2) {
        this.buf = b.slice(start)
        return null
      }
      const len = b[at]!
      const lcs = b[at + 1]!
      if (len === 0x00 && lcs === 0xff) {
        this.buf = b.slice(at + 2)
        return { type: 'ack' }
      }
      if (len === 0xff && lcs === 0x00) {
        this.buf = b.slice(at + 2)
        return { type: 'nack' }
      }
      if (((len + lcs) & 0xff) !== 0 || len === 0) {
        // Not a frame after all: look again from the next byte.
        this.buf = b.slice(start + 1)
        continue
      }
      if (b.length < at + 2 + len + 1) {
        this.buf = b.slice(start)
        return null
      }
      const body = b.slice(at + 2, at + 2 + len)
      const dcs = b[at + 2 + len]!
      const sum = body.reduce((s, x) => s + x, 0)
      this.buf = b.slice(at + 2 + len + 1)
      if (((sum + dcs) & 0xff) !== 0) continue
      if (body[0] === TFI_ERROR) return { type: 'error' }
      if (body[0] !== TFI_CHIP || body.length < 2) continue
      return { type: 'response', cmd: body[1]!, data: Uint8Array.from(body.slice(2)) }
    }
  }
}

/** The link answered, but not as a PN532 does: probably another device on that port. */
export class NotPn532Error extends Error {
  constructor(message = 'No PN532 answered on that USB port') {
    super(message)
    this.name = 'NotPn532Error'
  }
}

/** InDataExchange came back with a status other than success (UM0701-02 §7.1). */
export class Pn532StatusError extends Error {
  readonly status: number
  constructor(status: number) {
    super(`The tag didn't answer (PN532 status 0x${status.toString(16).padStart(2, '0')})`)
    this.name = 'Pn532StatusError'
    this.status = status
  }
}

export class Pn532AbortError extends Error {
  constructor() {
    super('Tag scan cancelled')
    this.name = 'AbortError'
  }
}

/** A tag the chip found in the field (InListPassiveTarget, 106 kbps type A). */
export interface TagTarget {
  /** Logical number the chip gave the tag: InDataExchange addresses it by this. */
  tg: number
  /** ATQA, as the chip sends it (most significant byte first). */
  sensRes: number
  /** SAK: 0x00 for NTAG / Ultralight, 0x08 for MIFARE Classic 1K, 0x18 for 4K. */
  sak: number
  uid: Uint8Array
}

/** How long to wait for the ACK frame: the chip sends it at once. */
const ACK_TIMEOUT_MS = 500

export class Pn532 {
  private parser = new FrameParser()
  private link: ByteLink
  private signal?: AbortSignal

  constructor(link: ByteLink, signal?: AbortSignal) {
    this.link = link
    this.signal = signal
  }

  private throwIfAborted() {
    if (this.signal?.aborted) throw new Pn532AbortError()
  }

  private async nextFrame(deadlineMs: number): Promise<Pn532Frame | null> {
    while (true) {
      this.throwIfAborted()
      const frame = this.parser.next()
      if (frame) return frame
      const bytes = await this.link.read(deadlineMs)
      if (!bytes) return null
      this.parser.push(bytes)
    }
  }

  /**
   * Send a command and return the data of its response. Throws NotPn532Error
   * when nothing acknowledges it, so a wrong port shows up straight away.
   */
  async command(cmd: number, params: ArrayLike<number> = [], timeoutMs = 1000): Promise<Uint8Array> {
    this.throwIfAborted()
    await this.link.write(commandFrame(cmd, params))
    const ack = await this.nextFrame(Date.now() + ACK_TIMEOUT_MS)
    if (!ack) throw new NotPn532Error()
    if (ack.type === 'error') throw new Error(`The PN532 didn't accept command 0x${cmd.toString(16)}`)
    if (ack.type !== 'ack') throw new NotPn532Error('The USB port answered, but not as a PN532 reader')
    const deadline = Date.now() + timeoutMs
    while (true) {
      const frame = await this.nextFrame(deadline)
      if (!frame) {
        // Abort the command so the chip is ready for the next one.
        await this.link.write(ACK_FRAME).catch(() => {})
        throw new Error('The PN532 stopped answering')
      }
      if (frame.type === 'error') throw new Error(`The PN532 didn't accept command 0x${cmd.toString(16)}`)
      if (frame.type === 'response' && frame.cmd === cmd + 1) return frame.data
      // A stray ACK or a late answer to an earlier command: keep waiting.
    }
  }

  /**
   * Wake the chip from power-down (HSU needs a long preamble of 0x55 then
   * zeros, UM0701-02 §6.3.2.3) and put it in normal mode, which the first
   * command after waking must do.
   */
  async wake(): Promise<void> {
    await this.link.write(Uint8Array.from([0x55, 0x55, ...new Array<number>(14).fill(0)]))
    // Normal mode, the virtual-card timeout (unused here) and IRQ as the usual drivers set them.
    await this.command(CMD.samConfiguration, [0x01, 0x14, 0x01])
  }

  /** IC, version and revision: a PN532 reports IC 0x32. */
  async firmwareVersion(): Promise<{ ic: number; version: number; revision: number }> {
    const d = await this.command(CMD.getFirmwareVersion)
    if (d.length < 3) throw new NotPn532Error('The USB port answered, but not as a PN532 reader')
    return { ic: d[0]!, version: d[1]!, revision: d[2]! }
  }

  /**
   * How many times InListPassiveTarget looks for a tag before it answers "none"
   * (0xFF would make it wait forever, so a cancel couldn't get through).
   */
  async setPassiveRetries(retries: number): Promise<void> {
    // CfgItem 5: MxRtyATR, MxRtyPSL, MxRtyPassiveActivation.
    await this.command(CMD.rfConfiguration, [0x05, 0xff, 0x01, retries & 0xff])
  }

  /** The tag on the reader, or null when there is none (after the passive retries). */
  async findTag(timeoutMs = 3000): Promise<TagTarget | null> {
    const d = await this.command(CMD.inListPassiveTarget, [0x01, 0x00], timeoutMs)
    if (!d.length || d[0] === 0) return null
    // NbTg, Tg, SENS_RES (2), SEL_RES, NFCIDLength, NFCID1…
    if (d.length < 6) throw new Error('The PN532 sent a short tag answer')
    const uidLength = d[5]!
    if (d.length < 6 + uidLength) throw new Error('The PN532 sent a short tag answer')
    return {
      tg: d[1]!,
      sensRes: (d[2]! << 8) | d[3]!,
      sak: d[4]!,
      uid: d.slice(6, 6 + uidLength),
    }
  }

  /** Send bytes to the tag and return its answer (InDataExchange). */
  async exchange(tg: number, bytes: ArrayLike<number>): Promise<Uint8Array> {
    const d = await this.command(CMD.inDataExchange, [tg, ...Array.from(bytes)])
    if (!d.length) throw new Error('The PN532 sent an empty answer')
    const status = d[0]! & 0x3f
    if (status !== 0) throw new Pn532StatusError(status)
    return d.slice(1)
  }

  /** Let the tag go, so the next findTag selects it afresh. */
  async release(tg: number): Promise<void> {
    await this.command(CMD.inRelease, [tg]).catch(() => {})
  }
}
