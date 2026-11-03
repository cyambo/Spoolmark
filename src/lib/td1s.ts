/** BIQU / AJAX TD-1 / TD-1S USB ids from biqu-td1s */
export const TD1S_USB_VENDOR_ID = 0xe4b2
export const TD1S_USB_PRODUCT_ID = 0x0045
export const TD1S_BAUD = 115200

export interface Td1sMeasurement {
  td: number
  color: string
  raw: string
}

export type Td1sReadOptions = {
  timeoutMs?: number
  /** Progress / guidance while waiting for a measurement line. */
  onStatus?: (message: string) => void
  /** Non-measurement lines from the device (e.g. clearScreen). */
  onRawLine?: (line: string) => void
  signal?: AbortSignal
}

/** Parse a TD1S CSV line: fields[4]=TD, fields[5]=hex color (e.g. `5856212600,,,,3.7,7A2938`). */
export function parseTd1sMeasurement(line: string): Td1sMeasurement | null {
  const parts = line.split(',')
  if (parts.length < 6) return null

  const td = Number.parseFloat(parts[4].trim())
  if (!Number.isFinite(td)) return null

  const hex = parts[5].trim().replace(/^#/, '')
  if (!/^[0-9A-Fa-f]{6}$/.test(hex)) return null

  return {
    td,
    color: `#${hex.toUpperCase()}`,
    raw: line,
  }
}

export function isWebSerialSupported(): boolean {
  return typeof navigator !== 'undefined' && !!navigator.serial
}

export function isTd1sUsbPort(port: SerialPort): boolean {
  const info = port.getInfo()
  return info.usbVendorId === TD1S_USB_VENDOR_ID && info.usbProductId === TD1S_USB_PRODUCT_ID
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

function throwIfAborted(signal?: AbortSignal) {
  if (signal?.aborted) {
    const err = new Error('TD-1S scan cancelled')
    err.name = 'AbortError'
    throw err
  }
}

async function ensurePortClosed(port: SerialPort) {
  if (port.readable || port.writable) {
    try {
      await port.close()
    } catch {
      /* ignore */
    }
  }
}

async function assertDtr(port: SerialPort) {
  // USB-CDC devices (and pyserial defaults) often need DTR before they stream.
  // Pulse low→high so a stuck session wakes the same way a fresh open would.
  try {
    await port.setSignals?.({ dataTerminalReady: false, requestToSend: false })
  } catch {
    /* optional */
  }
  try {
    await port.setSignals?.({ dataTerminalReady: true, requestToSend: true })
  } catch {
    /* optional */
  }
}

/**
 * Open a TD-1S over USB serial and wait for the next valid measurement.
 * The device typically only emits a CSV measurement after filament is inserted.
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
  const { onStatus, onRawLine, signal } = options

  throwIfAborted(signal)
  onStatus?.('Opening USB serial port…')

  await ensurePortClosed(port)

  try {
    await port.open({ baudRate: TD1S_BAUD, bufferSize: 255, flowControl: 'none' })
  } catch (err) {
    const msg = err instanceof Error ? err.message : String(err)
    if (
      /already open|InvalidStateError/i.test(msg) ||
      (err instanceof DOMException && err.name === 'InvalidStateError')
    ) {
      throw new Error(
        'TD-1 USB port is already open. Unplug/replug the cable, close HueForge if it is using the device, then try again.',
      )
    }
    if (/NetworkError|NotFoundError/i.test(msg)) {
      throw new Error(
        'Could not open the TD-1 USB port. Use a data-capable USB cable (not charge-only) and try again in Chrome or Edge.',
      )
    }
    throw err
  }

  await assertDtr(port)

  const readable = port.readable
  if (!readable) {
    await port.close().catch(() => undefined)
    throw new Error('TD-1 port has no readable stream')
  }

  const reader = readable.getReader()
  const decoder = new TextDecoder()
  let buffer = ''
  const deadline = Date.now() + timeoutMs
  const seen: string[] = []
  let gotAnyBytes = false

  onStatus?.('Listening on USB — insert filament into the TD-1…')

  try {
    while (Date.now() < deadline) {
      throwIfAborted(signal)
      const remaining = deadline - Date.now()
      const result = await Promise.race([
        reader.read(),
        new Promise<{ value?: Uint8Array; done: boolean }>((resolve) =>
          setTimeout(() => resolve({ done: false }), Math.min(400, remaining)),
        ),
      ])

      if (result.value && result.value.length) {
        gotAnyBytes = true
        buffer += decoder.decode(result.value, { stream: true })
        const lines = buffer.split(/\r?\n/)
        buffer = lines.pop() ?? ''
        for (const rawLine of lines) {
          const line = rawLine.trim()
          if (!line) continue
          const parsed = parseTd1sMeasurement(line)
          if (parsed) {
            onStatus?.(`Got TD ${parsed.td} · ${parsed.color}`)
            return parsed
          }
          seen.push(line)
          if (seen.length > 8) seen.shift()
          onRawLine?.(line)
          onStatus?.('Device is talking — still waiting for a measurement. Keep filament inserted…')
        }
      }

      if (result.done) break
    }

    if (!gotAnyBytes) {
      throw new Error(
        'No data from the TD-1 over USB. Unplug/replug, close HueForge, use a data cable, then click Scan again (paired ports skip the Connect dialog).',
      )
    }
    const tail = seen.length ? ` Last lines: ${seen.join(' | ')}` : ''
    throw new Error(
      `Timed out waiting for a TD-1 measurement. Insert filament fully and leave it in until a reading appears.${tail}`,
    )
  } finally {
    try {
      reader.releaseLock()
    } catch {
      /* ignore */
    }
    try {
      await port.setSignals?.({ dataTerminalReady: false, requestToSend: false })
    } catch {
      /* ignore */
    }
    try {
      await port.close()
    } catch {
      /* ignore */
    }
  }
}
