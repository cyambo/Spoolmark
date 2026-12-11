/**
 * BIQU / AJAX TD-1 / TD-1S over Web Serial.
 *
 * Protocol (matches TigerTag Studio + filacalc Web Serial integrations):
 *   1. open 115200 USB-CDC
 *   2. write `connect\\n` → expect `ready`
 *   3. write `P\\n` to start the measurement stream
 *   4. parse CSV / flexible TD+hex lines; ignore clearScreen / display,*
 *
 * CSV shape (biqu-td1s): fields[4]=TD, fields[5]=hex color
 * e.g. `5856212600,,,,3.7,7A2938`
 */
export const TD1S_USB_VENDOR_ID = 0xe4b2
export const TD1S_USB_PRODUCT_ID = 0x0045
/** Older AJAX TD-0 units (filacalc). */
export const TD0_USB_PRODUCT_ID = 0x0044
export const TD1S_BAUD = 115200

export interface Td1sMeasurement {
  td: number
  /** `#RRGGBB`; meaningless when `hasColor` is false (TD-0 sends TD only). */
  color: string
  hasColor: boolean
  red: number
  green: number
  blue: number
  raw: string
}

export type Td1sReadOptions = {
  timeoutMs?: number
  /** Progress / guidance while waiting for a measurement line. */
  onStatus?: (message: string) => void
  /** Non-measurement lines from the device (e.g. clearScreen, ready). */
  onRawLine?: (line: string) => void
  signal?: AbortSignal
  /**
   * Skip the HueForge-style connect/P handshake and only listen.
   * Useful for continuous-capture firmware that already streams CSV.
   */
  skipHandshake?: boolean
}

const HEX_COLOR = /^[0-9A-Fa-f]{6}$/
const CONTROL_LINE = /^(clearScreen|ready|licensed|done|No file named .*)$/i

function rgbFromHex(
  hex: string,
): Pick<Td1sMeasurement, 'red' | 'green' | 'blue' | 'color' | 'hasColor'> {
  const upper = hex.toUpperCase()
  return {
    color: `#${upper}`,
    hasColor: true,
    red: Number.parseInt(upper.slice(0, 2), 16),
    green: Number.parseInt(upper.slice(2, 4), 16),
    blue: Number.parseInt(upper.slice(4, 6), 16),
  }
}

/** Strict biqu-td1s / Digicrat CSV: last two fields are TD + 6-digit hex. */
export function parseTd1sCsv(line: string): Td1sMeasurement | null {
  const parts = line.split(',')
  if (parts.length < 6) return null

  // Prefer trailing TD,HEX (Digicrat td1_browser); also accept fixed [4],[5] (biqu-td1s).
  const tdRaw = parts[parts.length - 2].trim()
  const hexRaw = parts[parts.length - 1].trim().replace(/^#/, '')
  const td = Number.parseFloat(tdRaw)
  if (Number.isFinite(td) && HEX_COLOR.test(hexRaw)) {
    return { td, raw: line, ...rgbFromHex(hexRaw) }
  }

  const tdFixed = Number.parseFloat(parts[4].trim())
  const hexFixed = parts[5].trim().replace(/^#/, '')
  if (!Number.isFinite(tdFixed) || !HEX_COLOR.test(hexFixed)) return null

  return { td: tdFixed, raw: line, ...rgbFromHex(hexFixed) }
}

/**
 * Flexible extract used by TigerTag Studio when CSV layout varies
 * (labeled `TD:` fields, or hex with an immediately preceding float).
 */
export function parseTd1sFlexible(line: string): Td1sMeasurement | null {
  const rawParts = line.split(',').map((p) => p.trim())
  const parts = rawParts.filter((p) => p.length > 0)
  if (parts.length === 0) return null

  let td: number | null = null
  let hex: string | null = null

  for (let i = 0; i < parts.length; i++) {
    if (parts[i].toLowerCase().startsWith('td:')) {
      // `TD:3.2` or `TD:,3.2` (next field).
      const inline = parts[i].slice(3).replace(/^:/, '').trim()
      if (inline) {
        const v = Number.parseFloat(inline.replace(',', '.'))
        if (Number.isFinite(v)) td = v
      } else if (i + 1 < parts.length) {
        const v = Number.parseFloat(parts[i + 1].replace(',', '.'))
        if (Number.isFinite(v)) td = v
      }
      break
    }
  }

  for (let i = 0; i < parts.length; i++) {
    const cleaned = parts[i].replace(/^#/, '').replace(/\s/g, '')
    if (cleaned.length === 6 && HEX_COLOR.test(cleaned)) {
      hex = cleaned
      // Only the field immediately before the hex counts as TD (avoids
      // treating an earlier index/id as transmission distance).
      if (td == null && i > 0) {
        const v = Number.parseFloat(parts[i - 1].replace(',', '.'))
        if (Number.isFinite(v) && v >= 0 && v <= 40) td = v
      }
      break
    }
  }

  // TD-0 / filacalc style: measurement ends with a trailing comma and no hex.
  // The device has no colour sensor, so don't invent one (it used to be black).
  if (td == null && hex == null && line.trim().endsWith(',')) {
    const last = parts[parts.length - 1]
    const v = Number.parseFloat(last.replace(',', '.'))
    if (Number.isFinite(v) && v >= 0 && v <= 40) {
      return { td: v, raw: line, ...rgbFromHex('000000'), hasColor: false }
    }
  }

  if (td == null || hex == null) return null
  return { td, raw: line, ...rgbFromHex(hex) }
}

/** Parse a TD1S measurement line; ignore device control / OLED mirror traffic. */
export function parseTd1sMeasurement(line: string): Td1sMeasurement | null {
  const trimmed = line.trim()
  if (!trimmed) return null
  if (CONTROL_LINE.test(trimmed)) return null
  if (trimmed.toLowerCase().startsWith('display,')) return null

  return parseTd1sCsv(trimmed) ?? parseTd1sFlexible(trimmed)
}

export function isWebSerialSupported(): boolean {
  return typeof navigator !== 'undefined' && !!navigator.serial
}

export function isTd1sUsbPort(port: SerialPort): boolean {
  const info = port.getInfo()
  if (info.usbVendorId !== TD1S_USB_VENDOR_ID) return false
  return info.usbProductId === TD1S_USB_PRODUCT_ID || info.usbProductId === TD0_USB_PRODUCT_ID
}

function isLikelyUsbSerialPort(port: SerialPort): boolean {
  const info = port.getInfo()
  // Bluetooth SPP ports advertise a service class id; TD-1 is USB-CDC.
  return info.bluetoothServiceClassId == null
}

/**
 * Ports this origin already has permission for (Chrome “Paired”).
 * Prefer VID/PID matches; if Chrome omits ids, fall back to granted USB serial ports.
 * Calling requestPort() again for an already-paired device often shows Connect disabled —
 * getPorts() is the correct path.
 */
export async function getGrantedTd1sPorts(): Promise<SerialPort[]> {
  if (!navigator.serial) return []
  const ports = await navigator.serial.getPorts()
  const td1 = ports.filter(isTd1sUsbPort)
  if (td1.length > 0) return td1

  const usb = ports.filter(isLikelyUsbSerialPort)
  if (usb.length > 0) return usb

  return ports
}

function describeGranted(ports: SerialPort[]): string {
  if (ports.length === 1) {
    return isTd1sUsbPort(ports[0])
      ? 'Using previously paired TD-1 USB port (skipping Connect dialog)…'
      : 'Using previously paired USB serial port (skipping Connect dialog)…'
  }
  return `Using first of ${ports.length} paired USB serial ports (skipping Connect dialog)…`
}

/**
 * Resolve a TD-1 USB port without the Chrome chooser when the device is already Paired.
 *
 * Chrome lists already-paired ports with Connect grayed out — selecting them again does nothing.
 * Use getPorts() for that case; only call requestPort() when this origin has no grant yet.
 */
export async function acquireTd1sPort(options?: {
  forcePrompt?: boolean
  onStatus?: (message: string) => void
}): Promise<SerialPort> {
  if (!navigator.serial) {
    throw new Error('Web Serial is not available in this browser. Use Chrome or Edge on desktop.')
  }

  const granted = await getGrantedTd1sPorts()

  if (!options?.forcePrompt && granted.length > 0) {
    options?.onStatus?.(describeGranted(granted))
    return granted[0]
  }

  if (options?.forcePrompt && granted.length > 0) {
    options?.onStatus?.(
      'Chrome may show TD-1 as Paired with Connect disabled — Cancel that dialog to reuse the paired port, or pick another…',
    )
  } else {
    options?.onStatus?.('Pick your TD-1 USB serial port (cu.usbmodem… on Mac)…')
  }

  // No VID/PID filters — filtered choosers on macOS often list the device but leave Connect disabled.
  try {
    return await navigator.serial.requestPort()
  } catch (err) {
    // User cancelled the chooser (Connect grayed out on Paired). Reuse the grant.
    if (granted.length > 0 && err instanceof DOMException && err.name === 'NotFoundError') {
      options?.onStatus?.(describeGranted(granted))
      return granted[0]
    }
    throw err
  }
}

/** @deprecated Prefer acquireTd1sPort — kept for older call sites. */
export async function requestTd1sPort(options?: { anyPort?: boolean }): Promise<SerialPort> {
  return acquireTd1sPort({ forcePrompt: true, onStatus: undefined }).then(async (port) => {
    if (!options?.anyPort && !isTd1sUsbPort(port)) {
      // Still allow; some OS builds omit usbVendorId on getInfo until open.
    }
    return port
  })
}

function abortError(): Error {
  const err = new Error('TD-1 scan cancelled')
  err.name = 'AbortError'
  return err
}

function throwIfAborted(signal?: AbortSignal) {
  if (signal?.aborted) throw abortError()
}

async function writeAscii(port: SerialPort, text: string) {
  const writable = port.writable
  if (!writable) throw new Error('TD-1 port has no writable stream')
  const writer = writable.getWriter()
  try {
    const payload = text.endsWith('\n') ? text : `${text}\n`
    await writer.write(new TextEncoder().encode(payload))
  } finally {
    writer.releaseLock()
  }
}

export type LinePump = {
  /** Next non-empty line, or null at the deadline / end of stream. */
  nextLine: (deadlineMs: number) => Promise<string | null>
  gotAnyBytes: () => boolean
  /** Cancel the reader and release its lock so the port can close. */
  release: () => Promise<void>
}

type ReadResult = { value?: Uint8Array; done: boolean }

/**
 * Split a byte stream into lines with at most ONE read in flight.
 *
 * A read that loses a race against a timer is kept and awaited next time:
 * abandoning it (and starting another read) queues reads on the stream, and the
 * chunk that eventually arrives goes to the abandoned read and is lost. That is
 * how the device's lines went missing.
 */
export function createLinePump(
  reader: ReadableStreamDefaultReader<Uint8Array>,
  signal?: AbortSignal,
): LinePump {
  const decoder = new TextDecoder()
  let buffer = ''
  let gotBytes = false
  let closed = false
  let pending: Promise<ReadResult> | null = null

  // Wake a waiting read immediately on cancel instead of after the next tick.
  const onAbort = () => {
    void reader.cancel().catch(() => {})
  }
  signal?.addEventListener('abort', onAbort, { once: true })

  function takeLine(): string | null {
    while (true) {
      const m = /\r\n|\n|\r/.exec(buffer)
      if (!m) return null
      const line = buffer.slice(0, m.index).trim()
      buffer = buffer.slice(m.index + m[0].length)
      if (line) return line
    }
  }

  async function nextLine(deadlineMs: number): Promise<string | null> {
    while (true) {
      throwIfAborted(signal)
      const line = takeLine()
      if (line != null) return line
      if (closed) {
        const tail = buffer.trim()
        buffer = ''
        return tail || null
      }
      const remaining = deadlineMs - Date.now()
      if (remaining <= 0) return null

      if (!pending) pending = reader.read() as Promise<ReadResult>
      let timer: ReturnType<typeof setTimeout> | undefined
      const timeout = new Promise<'timeout'>((resolve) => {
        timer = setTimeout(() => resolve('timeout'), remaining)
      })
      let result: ReadResult | 'timeout'
      try {
        result = await Promise.race([pending, timeout])
      } catch (err) {
        // Stream errored (device unplugged, or cancelled on abort).
        pending = null
        throwIfAborted(signal)
        closed = true
        buffer += decoder.decode()
        if (buffer.trim()) continue
        throw err
      } finally {
        clearTimeout(timer)
      }
      if (result === 'timeout') continue // keep `pending` for next time
      pending = null
      if (result.value && result.value.length) {
        gotBytes = true
        buffer += decoder.decode(result.value, { stream: true })
      }
      if (result.done) {
        closed = true
        buffer += decoder.decode()
      }
    }
  }

  return {
    nextLine,
    gotAnyBytes: () => gotBytes,
    release: async () => {
      signal?.removeEventListener('abort', onAbort)
      // cancel() settles any read in flight; only then can the lock go.
      try {
        await reader.cancel()
      } catch {
        /* ignore */
      }
      try {
        reader.releaseLock()
      } catch {
        /* ignore */
      }
    },
  }
}

/** How long to listen passively before trying the HueForge-style handshake. */
const PASSIVE_LISTEN_MS = 3000

/**
 * Open a TD-1 / TD-1S over USB serial and wait for the next valid measurement.
 *
 * The TD-1S streams `…,TD,HEX` CSV lines on its own when filament is inserted
 * (this is all Digicrat's td1_browser and the biqu-td1s reader do), so we only
 * listen. If the device stays completely silent for a few seconds we send the
 * `connect` / `P` commands once, for firmware that waits for them.
 */
export async function readTd1sOnce(
  port: SerialPort,
  timeoutMsOrOptions: number | Td1sReadOptions = 30000,
): Promise<Td1sMeasurement> {
  const options: Td1sReadOptions =
    typeof timeoutMsOrOptions === 'number'
      ? { timeoutMs: timeoutMsOrOptions }
      : timeoutMsOrOptions
  const timeoutMs = options.timeoutMs ?? 30000
  const { onStatus, onRawLine, signal, skipHandshake } = options

  throwIfAborted(signal)
  onStatus?.('Opening USB serial port…')

  if (port.readable || port.writable) {
    // Our own earlier session should have closed it; try once anyway.
    try {
      await port.close()
    } catch {
      /* still locked: open() below reports it */
    }
  }

  try {
    await port.open({ baudRate: TD1S_BAUD })
  } catch (err) {
    const msg = err instanceof Error ? err.message : String(err)
    if (
      /already open|InvalidStateError/i.test(msg) ||
      (err instanceof DOMException && err.name === 'InvalidStateError')
    ) {
      throw new Error(
        'TD-1 USB port is already open (HueForge or another tab may be using it). Close it, unplug/replug the TD-1, then try again.',
      )
    }
    if (/NetworkError|NotFoundError/i.test(msg)) {
      throw new Error(
        'Could not open the TD-1 USB port. Use a data-capable USB cable (not charge-only) and try again in Chrome or Edge.',
      )
    }
    throw err
  }

  // USB-CDC firmware often only writes once the host asserts DTR. Never pulse it
  // low or touch RTS: on ESP32-style USB serial that sequence resets the chip.
  try {
    await port.setSignals?.({ dataTerminalReady: true })
  } catch {
    /* optional */
  }

  const readable = port.readable
  if (!readable) {
    await port.close().catch(() => {})
    throw new Error('TD-1 port has no readable stream')
  }
  const pump = createLinePump(readable.getReader(), signal)
  const deadline = Date.now() + timeoutMs
  const seen: string[] = []
  let handshakeSent = !!skipHandshake

  try {
    onStatus?.('Listening on USB — insert filament into the TD-1…')

    while (Date.now() < deadline) {
      throwIfAborted(signal)
      const wait = handshakeSent ? deadline : Math.min(deadline, Date.now() + PASSIVE_LISTEN_MS)
      const line = await pump.nextLine(wait)
      if (line == null) {
        if (!handshakeSent && !pump.gotAnyBytes() && Date.now() < deadline) {
          handshakeSent = true
          onStatus?.('TD-1 is quiet — sending connect / P…')
          try {
            await writeAscii(port, 'connect')
            await writeAscii(port, 'P')
          } catch {
            /* passive listen continues */
          }
        } else if (pump.gotAnyBytes()) {
          handshakeSent = true // device is talking; no need to poke it
        }
        continue
      }

      const parsed = parseTd1sMeasurement(line)
      if (parsed) {
        onStatus?.(`Got TD ${parsed.td}${parsed.hasColor ? ` · ${parsed.color}` : ''}`)
        return parsed
      }

      handshakeSent = true
      seen.push(line)
      if (seen.length > 8) seen.shift()
      onRawLine?.(line)
      if (/^ready$/i.test(line)) {
        // Command-mode firmware acknowledged `connect`: start the stream.
        await writeAscii(port, 'P').catch(() => {})
        onStatus?.('TD-1 ready — insert filament for a reading…')
      } else if (/^clearScreen$/i.test(line)) {
        onStatus?.('Filament removed — insert filament for a reading…')
      } else {
        onStatus?.('TD-1 connected — waiting for a reading. Keep filament inserted…')
      }
    }

    if (!pump.gotAnyBytes()) {
      throw new Error(
        'No data from the TD-1 over USB. Unplug/replug it, close HueForge, use a data cable, then click Scan again.',
      )
    }
    const tail = seen.length ? ` Last lines: ${seen.join(' | ')}` : ''
    throw new Error(
      `Timed out waiting for a TD-1 measurement. Insert filament fully and leave it in until a reading appears.${tail}`,
    )
  } catch (err) {
    if (signal?.aborted) throw abortError()
    throw err
  } finally {
    await pump.release()
    try {
      await port.close()
    } catch {
      /* ignore */
    }
  }
}
