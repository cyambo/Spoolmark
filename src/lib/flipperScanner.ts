/**
 * Scanning a spool's tag with a Flipper Zero over USB. The Flipper's serial
 * port is a command line: its `nfc` › `dump` command reads the tag on its back
 * and saves a .nfc file on the SD card, which `storage read` then prints back
 * (flipperNfc.ts parses it). The file is removed afterwards. Nothing is
 * written to the tag.
 *
 * The commands and their replies are as the official firmware's
 * applications/main/nfc/cli and applications/services/storage/storage_cli.c
 * define them.
 */
import { parseFlipperNfc } from './flipperNfc'
import { Pn532AbortError, type ByteLink } from './pn532'
import type { ReadTagOptions } from './tagReader'
import type { TagDump } from './spoolTags'

/** The Flipper's USB ids: STMicroelectronics' virtual serial port. */
export const FLIPPER_USB = { usbVendorId: 0x0483, usbProductId: 0x5740 }

export const SCAN_FILE = '/ext/nfc/spoolmark_scan.nfc'

/** How long one `dump` looks for a tag; a cancel waits no longer than this. */
const DUMP_TIMEOUT_MS = 2000

export function isFlipperPort(port: Pick<SerialPort, 'getInfo'>): boolean {
  const info = port.getInfo()
  return info.usbVendorId === FLIPPER_USB.usbVendorId && info.usbProductId === FLIPPER_USB.usbProductId
}

/** Nothing on the port answered as a Flipper's command line does. */
export class NotFlipperError extends Error {}

/** Terminal color and cursor codes. */
// eslint-disable-next-line no-control-regex
const ANSI = /\x1b\[[0-9;?]*[A-Za-z]/g

class FlipperCli {
  private readonly decoder = new TextDecoder()
  private readonly link: ByteLink
  private readonly signal?: AbortSignal

  constructor(link: ByteLink, signal?: AbortSignal) {
    this.link = link
    this.signal = signal
  }

  private send(text: string) {
    return this.link.write(new TextEncoder().encode(text))
  }

  /** What arrives up to the next prompt, or null when none comes in time. */
  async readToPrompt(timeoutMs: number): Promise<string | null> {
    const deadline = Date.now() + timeoutMs
    let text = ''
    for (;;) {
      if (this.signal?.aborted) throw new Pn532AbortError()
      const bytes = await this.link.read(deadline)
      if (!bytes) return null
      text += this.decoder.decode(bytes, { stream: true })
      const plain = text.replace(ANSI, '')
      // "…>: " is the prompt: ">: " at the top level, "[nfc]>: " in nfc.
      if (plain.endsWith('>: ')) return plain
    }
  }

  /** Send a command and return what it printed. */
  async run(command: string, timeoutMs = 5000): Promise<string> {
    await this.send(`${command}\r`)
    const reply = await this.readToPrompt(timeoutMs)
    if (reply === null) throw new Error('The Flipper stopped answering. Unplug it, plug it back in and scan again.')
    return reply
  }

  /** The command line greets a new connection; ask for a prompt if it didn't. */
  async connect(): Promise<void> {
    if ((await this.readToPrompt(2000)) !== null) return
    await this.send('\r')
    if ((await this.readToPrompt(2000)) !== null) return
    throw new NotFlipperError('No Flipper command line answered on that port')
  }
}

/** The file `storage read` printed: what follows its "Size: n" line, without the prompt. */
function storedText(reply: string): string | null {
  const size = /Size: \d+\r?\n/.exec(reply)
  if (!size) return null
  return reply.slice(size.index + size[0].length).replace(/\s*[^\n]*>: $/, '')
}

/** Read one tag with the Flipper on the other end of `link`. */
export async function readFlipperTag(link: ByteLink, options: ReadTagOptions = {}): Promise<TagDump> {
  const { timeoutMs = 60000, signal, onStatus } = options
  const cli = new FlipperCli(link, signal)
  await cli.connect()
  // Both fail harmlessly: the folder usually exists, the file usually doesn't.
  await cli.run('storage mkdir /ext/nfc')
  await cli.run(`storage remove ${SCAN_FILE}`)

  const opened = await cli.run('nfc')
  if (/NFC app is running/.test(opened)) throw new Error('Close the NFC app on the Flipper, then scan again.')
  if (!/\[nfc\]>: $/.test(opened)) {
    throw new Error('This Flipper’s firmware has no NFC commands. Update it, then scan again.')
  }
  onStatus?.('Hold the spool’s tag flat on the back of the Flipper…')
  const deadline = Date.now() + timeoutMs
  for (;;) {
    if (signal?.aborted) throw new Pn532AbortError()
    const reply = await cli.run(`dump -f ${SCAN_FILE} -t ${DUMP_TIMEOUT_MS}`, DUMP_TIMEOUT_MS + 10000)
    if (reply.includes('Dump saved to')) break
    if (/doesn't exist/.test(reply)) throw new Error('The Flipper needs an SD card to read a tag. Put one in and scan again.')
    if (reply.includes('Dumping as "Mifare Classic"') && reply.includes('Error:')) {
      throw new Error(
        'The Flipper has no keys for this tag (Bambu Lab tags are locked). Scan it with a PN532 reader instead.',
      )
    }
    if (Date.now() >= deadline) {
      throw new Error('No tag read. Hold the spool’s tag flat on the back of the Flipper and scan again.')
    }
  }
  onStatus?.('Copying the tag from the Flipper…')
  await cli.run('exit')
  const text = storedText(await cli.run(`storage read ${SCAN_FILE}`, 10000))
  await cli.run(`storage remove ${SCAN_FILE}`)
  if (text === null) throw new Error('The Flipper couldn’t read back the tag it saved. Check its SD card.')
  return parseFlipperNfc(text)
}
