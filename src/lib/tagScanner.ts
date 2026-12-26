/**
 * Scanning a spool's NFC tag over Web Serial (desktop Chrome and Edge), with
 * one of two readers, told apart by the port's USB ids:
 *
 * - A PN532: a "PN532 USB" board, or a PN532 module on a USB-serial adapter,
 *   set to its serial (HSU) mode at 115200 baud (tagReader.ts).
 * - A Flipper Zero, through its command line (flipperScanner.ts).
 *
 * Nothing leaves the browser: the tag is read and parsed here (spoolTags.ts).
 */
import { isFlipperPort, readFlipperTag } from './flipperScanner'
import { Pn532, type ByteLink } from './pn532'
import { readSpoolTag, type ReadTagOptions } from './tagReader'
import type { TagDump } from './spoolTags'
import { isTd1sUsbPort, isWebSerialSupported } from './td1s'

export { isWebSerialSupported }

export const PN532_BAUD = 115200

/** USB ids of the port the user last picked for the tag reader (localStorage). */
export const TAG_READER_PORT_KEY = 'spoolmark.tagReaderPort'

/** The port the user picked this session, reused without asking. */
let pickedPort: SerialPort | null = null

type PortIds = { usbVendorId?: number; usbProductId?: number }

function rememberedIds(storage: Pick<Storage, 'getItem'> | undefined): PortIds | null {
  try {
    const raw = JSON.parse(storage?.getItem(TAG_READER_PORT_KEY) ?? 'null') as unknown
    if (!raw || typeof raw !== 'object') return null
    const { usbVendorId, usbProductId } = raw as PortIds
    return typeof usbVendorId === 'number' && typeof usbProductId === 'number' ? { usbVendorId, usbProductId } : null
  } catch {
    return null
  }
}

/**
 * The port to reuse without the chooser: the one picked this session, else
 * the one paired port with the USB ids of the port picked last time. Never a
 * TD-1 (its own scan owns that port), and never a guess between several
 * matching ports, because a scan writes to the port it opens.
 */
export function pickGrantedPort(
  ports: readonly SerialPort[],
  picked: SerialPort | null,
  remembered: PortIds | null,
): SerialPort | null {
  if (picked && ports.includes(picked)) return picked
  if (!remembered) return null
  const matches = ports.filter((p) => {
    const info = p.getInfo()
    return (
      !isTd1sUsbPort(p) &&
      info.usbVendorId === remembered.usbVendorId &&
      info.usbProductId === remembered.usbProductId
    )
  })
  return matches.length === 1 ? matches[0]! : null
}

/** The tag reader's port: a paired one when it is clear which, else the browser's chooser. */
export async function acquireTagReaderPort(options: { forcePrompt?: boolean } = {}): Promise<SerialPort> {
  if (!navigator.serial) throw new Error('Scanning tags needs Chrome or Edge on a computer')
  if (!options.forcePrompt) {
    const granted = pickGrantedPort(await navigator.serial.getPorts(), pickedPort, rememberedIds(globalThis.localStorage))
    if (granted) return granted
  }
  const port = await navigator.serial.requestPort()
  pickedPort = port
  const { usbVendorId, usbProductId } = port.getInfo()
  try {
    if (usbVendorId != null && usbProductId != null) {
      localStorage.setItem(TAG_READER_PORT_KEY, JSON.stringify({ usbVendorId, usbProductId }))
    }
  } catch {
    /* storage full or blocked: the chooser just opens again next time */
  }
  return port
}

/** Whether the reader picked last time is a Flipper Zero (for bug reports). */
export function lastReaderWasFlipper(storage = globalThis.localStorage): boolean {
  const ids = rememberedIds(storage)
  return !!ids && isFlipperPort({ getInfo: () => ids })
}

/** Forget the reused port, so the next scan asks which port the reader is on. */
export function forgetTagReaderPort() {
  pickedPort = null
  try {
    localStorage.removeItem(TAG_READER_PORT_KEY)
  } catch {
    /* ignore */
  }
}

/**
 * A ByteLink over an open port's streams. At most one read is in flight: a
 * read that loses the race against its deadline is kept for the next call,
 * because starting another would hand the bytes to the abandoned one (the
 * same reason createLinePump in td1s.ts keeps its read).
 */
export function serialLink(
  reader: ReadableStreamDefaultReader<Uint8Array>,
  writer: WritableStreamDefaultWriter<Uint8Array>,
): ByteLink & { release: () => Promise<void> } {
  let pending: Promise<ReadableStreamReadResult<Uint8Array>> | null = null
  let releasing: Promise<void> | null = null
  return {
    write: (bytes) => writer.write(bytes),
    async read(deadlineMs) {
      const remaining = deadlineMs - Date.now()
      if (remaining <= 0) return null
      if (!pending) pending = reader.read()
      let timer: ReturnType<typeof setTimeout> | undefined
      const timeout = new Promise<'timeout'>((resolve) => {
        timer = setTimeout(() => resolve('timeout'), remaining)
      })
      try {
        const result = await Promise.race([pending, timeout])
        if (result === 'timeout') return null
        pending = null
        if (result.done) throw new Error('The tag reader was unplugged')
        return result.value ?? new Uint8Array()
      } catch (err) {
        pending = null
        throw err
      } finally {
        clearTimeout(timer)
      }
    },
    // Every caller gets the same promise: a cancel starts the release, and the
    // scan's cleanup must wait for it before closing the port, or the close
    // fails on locked streams and the next scan finds the port still open.
    release() {
      releasing ??= (async () => {
        try {
          await reader.cancel()
        } catch {
          /* ignore */
        }
        reader.releaseLock()
        try {
          await writer.close()
        } catch {
          /* ignore */
        }
        writer.releaseLock()
      })()
      return releasing
    },
  }
}

/** Open the port, read one tag with the reader on it and close the port again. */
export async function scanTagOnPort(port: SerialPort, options: ReadTagOptions = {}): Promise<TagDump> {
  try {
    await port.open({ baudRate: PN532_BAUD })
  } catch (err) {
    if (err instanceof DOMException && err.name === 'InvalidStateError') {
      throw new Error('The tag reader’s port is already open in another tab or app. Close it there and scan again.')
    }
    throw new Error('Could not open the tag reader’s USB port. Check the cable and scan again.')
  }
  const readable = port.readable
  const writable = port.writable
  if (!readable || !writable) {
    await port.close().catch(() => {})
    throw new Error('The tag reader’s USB port can’t be read')
  }
  const flipper = isFlipperPort(port)
  // The Flipper starts its command line when DTR goes on.
  if (flipper) await port.setSignals?.({ dataTerminalReady: true }).catch(() => {})
  const link = serialLink(readable.getReader(), writable.getWriter())
  // Cancel the read in flight at once, so a cancel doesn't wait for the chip's timeout.
  const onAbort = () => void link.release()
  options.signal?.addEventListener('abort', onAbort, { once: true })
  try {
    if (flipper) return await readFlipperTag(link, options)
    return await readSpoolTag(new Pn532(link, options.signal), options)
  } catch (err) {
    if (options.signal?.aborted) {
      const abort = new Error('Tag scan canceled')
      abort.name = 'AbortError'
      throw abort
    }
    throw err
  } finally {
    options.signal?.removeEventListener('abort', onAbort)
    await link.release().catch(() => {})
    await port.close().catch(() => {})
  }
}
