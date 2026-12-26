/**
 * Scanning a spool's tag with a Flipper Zero over USB. The Flipper's serial
 * port is a command line: its `nfc` › `dump` command reads the tag on its back
 * and saves a .nfc file on the SD card, which `storage read` then prints back
 * (flipperNfc.ts parses it). The file is removed afterwards. Nothing is
 * written to the tag.
 *
 * A Bambu Lab tag is locked, and `dump` takes no key: it only uses the keys
 * cached on the card for that tag's ID (applications/main/nfc/helpers/
 * mf_classic_key_cache.c). So the keys are derived here (bambuTag.ts), put
 * there for the one read and removed again; a cache the Flipper already had
 * is set aside and put back.
 *
 * The commands and their replies are as the official firmware's
 * applications/main/nfc/cli and applications/services/storage/storage_cli.c
 * define them.
 */
import { bambuSectorKeys } from './bambuTag'
import { flipperNfcUid, parseFlipperNfc } from './flipperNfc'
import { Pn532AbortError, type ByteLink } from './pn532'
import type { ReadTagOptions } from './tagReader'
import type { TagDump } from './spoolTags'

/** The Flipper's USB ids: STMicroelectronics' virtual serial port. */
export const FLIPPER_USB = { usbVendorId: 0x0483, usbProductId: 0x5740 }

export const SCAN_FILE = '/ext/nfc/spoolmark_scan.nfc'

const KEY_CACHE_FOLDER = '/ext/nfc/.cache'

/** How long one `dump` looks for a tag; a cancel waits no longer than this. */
const DUMP_TIMEOUT_MS = 2000
/** Reading all of a locked tag takes longer than finding one. */
const UNLOCK_TIMEOUT_MS = 15000

const hex = (bytes: Uint8Array, separator = '') =>
  Array.from(bytes, (b) => b.toString(16).padStart(2, '0').toUpperCase()).join(separator)

/** Where the Flipper looks for a MIFARE Classic tag's keys. */
export const keyCachePath = (uid: Uint8Array) => `${KEY_CACHE_FOLDER}/${hex(uid)}.keys`

/** The key cache file for a Bambu Lab tag: the A key of each of its 16 sectors. */
export function keyCacheFile(keys: readonly Uint8Array[]): string {
  return [
    'Filetype: Flipper NFC keys',
    'Version: 1',
    'Mifare Classic type: 1K',
    'Key A map: 000000000000FFFF',
    'Key B map: 0000000000000000',
    ...keys.map((key, i) => `Key A sector ${i}: ${hex(key, ' ')}`),
    '',
  ].join('\n')
}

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

  /** Write a new file on the card: `write_chunk` takes exactly the bytes it is told of. */
  async writeFile(path: string, content: string): Promise<void> {
    const bytes = new TextEncoder().encode(content)
    await this.send(`storage write_chunk ${path} ${bytes.length}\r`)
    const deadline = Date.now() + 5000
    let reply = ''
    while (!/Ready\r?\n/.test(reply)) {
      const chunk = await this.link.read(deadline)
      if (!chunk || /Storage error/.test(reply)) throw new Error('Could not write to the Flipper’s SD card.')
      reply += this.decoder.decode(chunk, { stream: true })
    }
    await this.link.write(bytes)
    if ((await this.readToPrompt(5000)) === null) throw new Error('Could not write to the Flipper’s SD card.')
  }

  async exists(path: string): Promise<boolean> {
    return (await this.run(`storage stat ${path}`)).includes('File, size')
  }

  /** One `dump` in the nfc command line, leaving it afterwards; true when it saved the file. */
  async dumpOnce(protocol: string, timeoutMs: number): Promise<boolean> {
    await this.run('nfc')
    const reply = await this.run(`dump -p ${protocol} -f ${SCAN_FILE} -t ${timeoutMs}`, timeoutMs + 10000)
    await this.run('exit')
    return reply.includes('Dump saved to')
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

/** The file the last `dump` saved, which is then removed from the card. */
async function takeScanFile(cli: FlipperCli): Promise<string> {
  const text = storedText(await cli.run(`storage read ${SCAN_FILE}`, 10000))
  await cli.run(`storage remove ${SCAN_FILE}`)
  if (text === null) throw new Error('The Flipper couldn’t read back the tag it saved. Check its SD card.')
  return text
}

/**
 * Read the locked tag on the Flipper as a Bambu Lab tag. Starts and ends at
 * the top-level prompt.
 */
async function readLockedTag(cli: FlipperCli): Promise<TagDump> {
  const lost = 'Lost the tag while unlocking it. Hold it still on the back of the Flipper and scan again.'
  if (!(await cli.dumpOnce('14_3a', DUMP_TIMEOUT_MS))) throw new Error(lost)
  const uid = flipperNfcUid(await takeScanFile(cli))
  if (!uid) throw new Error(lost)

  const cache = keyCachePath(uid)
  const aside = `${cache}.spoolmark`
  await cli.run(`storage mkdir ${KEY_CACHE_FOLDER}`)
  // A file set aside already is the Flipper's own, from a scan that was cut off.
  if (await cli.exists(cache)) {
    if (await cli.exists(aside)) await cli.run(`storage remove ${cache}`)
    else await cli.run(`storage rename ${cache} ${aside}`)
  }
  try {
    await cli.writeFile(cache, keyCacheFile(await bambuSectorKeys(uid)))
    if (!(await cli.dumpOnce('mfc', UNLOCK_TIMEOUT_MS))) throw new Error(lost)
    const text = await takeScanFile(cli)
    try {
      return parseFlipperNfc(text)
    } catch {
      throw new Error('This tag didn’t unlock with Bambu Lab’s keys: it isn’t a Bambu Lab tag, or it moved.')
    }
  } finally {
    // After a cancel the link is closed, and the tag's keys stay on the card.
    try {
      await cli.run(`storage remove ${cache}`)
      if (await cli.exists(aside)) await cli.run(`storage rename ${aside} ${cache}`)
    } catch {
      /* keep the scan's own result */
    }
  }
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
      onStatus?.('Unlocking the tag… keep it on the Flipper')
      await cli.run('exit')
      return readLockedTag(cli)
    }
    if (Date.now() >= deadline) {
      throw new Error('No tag read. Hold the spool’s tag flat on the back of the Flipper and scan again.')
    }
  }
  onStatus?.('Copying the tag from the Flipper…')
  await cli.run('exit')
  const text = await takeScanFile(cli)
  try {
    return parseFlipperNfc(text)
  } catch (err) {
    // With only some keys saved for a tag, `dump` saves it with blocks unread.
    if (!text.includes('Device type: Mifare Classic')) throw err
    onStatus?.('Unlocking the tag… keep it on the Flipper')
    return readLockedTag(cli)
  }
}
