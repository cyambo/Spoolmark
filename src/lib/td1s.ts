/** BIQU / AJAX TD-1S USB ids from biqu-td1s */
export const TD1S_USB_VENDOR_ID = 0xe4b2
export const TD1S_USB_PRODUCT_ID = 0x0045
export const TD1S_BAUD = 115200

export const SAMPLE_TD1S_LINE = 'TD1S,1,2,3,1.40,C0392B'

export interface Td1sMeasurement {
  td: number
  color: string
  red: number
  green: number
  blue: number
  raw: string
}

/** Parse a TD1S CSV line: fields[4]=TD, fields[5]=hex color */
export function parseTd1sMeasurement(line: string): Td1sMeasurement | null {
  const parts = line.split(',')
  if (parts.length < 6) return null

  const td = Number.parseFloat(parts[4].trim())
  if (!Number.isFinite(td)) return null

  const hex = parts[5].trim().replace(/^#/, '')
  if (!/^[0-9A-Fa-f]{6}$/.test(hex)) return null

  const color = `#${hex.toUpperCase()}`
  return {
    td,
    color,
    red: Number.parseInt(hex.slice(0, 2), 16),
    green: Number.parseInt(hex.slice(2, 4), 16),
    blue: Number.parseInt(hex.slice(4, 6), 16),
    raw: line,
  }
}

export function isWebSerialSupported(): boolean {
  return typeof navigator !== 'undefined' && !!navigator.serial
}

export function isTd1sPort(port: SerialPort): boolean {
  const info = port.getInfo()
  return info.usbVendorId === TD1S_USB_VENDOR_ID && info.usbProductId === TD1S_USB_PRODUCT_ID
}

export async function requestTd1sPort(): Promise<SerialPort> {
  if (!navigator.serial) {
    throw new Error('Web Serial is not available in this browser. Use Chrome or Edge on desktop.')
  }
  return navigator.serial.requestPort({
    filters: [{ usbVendorId: TD1S_USB_VENDOR_ID, usbProductId: TD1S_USB_PRODUCT_ID }],
  })
}

export async function openTd1sPort(): Promise<SerialPort> {
  if (!navigator.serial) {
    throw new Error('Web Serial is not available in this browser. Use Chrome or Edge on desktop.')
  }
  const existing = await navigator.serial.getPorts()
  const known = existing.find(isTd1sPort)
  return known ?? requestTd1sPort()
}

async function ensureOpen(port: SerialPort) {
  try {
    await port.open({ baudRate: TD1S_BAUD })
  } catch (err) {
    const message = err instanceof Error ? err.message : String(err)
    if (!/already open/i.test(message)) throw err
  }
}

/**
 * Decode a serial byte stream into trimmed lines.
 */
export async function* decodeSerialLines(
  readable: ReadableStream<Uint8Array>,
  signal?: AbortSignal,
): AsyncGenerator<string> {
  const reader = readable.getReader()
  const decoder = new TextDecoder()
  let buffer = ''
  try {
    while (!signal?.aborted) {
      const result = await Promise.race([
        reader.read(),
        new Promise<{ value?: Uint8Array; done: boolean }>((resolve) => {
          const timer = setTimeout(() => resolve({ done: false }), 400)
          signal?.addEventListener('abort', () => {
            clearTimeout(timer)
            resolve({ done: true })
          }, { once: true })
        }),
      ])
      if (signal?.aborted) break
      if (result.value && result.value.length) {
        buffer += decoder.decode(result.value, { stream: true })
        const lines = buffer.split(/\r?\n/)
        buffer = lines.pop() ?? ''
        for (const line of lines) {
          const trimmed = line.trim()
          if (trimmed) yield trimmed
        }
      }
      if (result.done) break
    }
    const tail = (buffer + decoder.decode()).trim()
    if (tail) yield tail
  } finally {
    try {
      reader.releaseLock()
    } catch {
      /* ignore */
    }
  }
}

/**
 * Open a TD-1S and wait for the next valid measurement (or timeout).
 */
export async function readTd1sOnce(
  port: SerialPort,
  timeoutMs = 30000,
): Promise<Td1sMeasurement> {
  await ensureOpen(port)
  const readable = port.readable
  if (!readable) {
    await port.close()
    throw new Error('TD-1S port has no readable stream')
  }

  const abort = new AbortController()
  const timer = setTimeout(() => abort.abort(), timeoutMs)
  try {
    for await (const line of decodeSerialLines(readable, abort.signal)) {
      const parsed = parseTd1sMeasurement(line)
      if (parsed) return parsed
    }
    throw new Error('Timed out waiting for a TD-1S measurement. Insert filament and try again.')
  } finally {
    clearTimeout(timer)
    try {
      await port.close()
    } catch {
      /* ignore */
    }
  }
}

export class Td1sLiveReader {
  private port: SerialPort | null = null
  private abort: AbortController | null = null

  get connected() {
    return this.port !== null
  }

  async start(
    onMeasurement: (measurement: Td1sMeasurement) => void,
    onError: (error: Error) => void,
  ) {
    await this.stop()
    const port = await openTd1sPort()
    await ensureOpen(port)
    if (!port.readable) {
      await port.close()
      throw new Error('TD-1S port has no readable stream')
    }
    this.port = port
    this.abort = new AbortController()
    const { signal } = this.abort
    void (async () => {
      try {
        for await (const line of decodeSerialLines(port.readable!, signal)) {
          const parsed = parseTd1sMeasurement(line)
          if (parsed) onMeasurement(parsed)
        }
        if (!signal.aborted) {
          onError(new Error('TD-1S stopped sending. Reconnect and insert filament.'))
        }
      } catch (err) {
        if (!signal.aborted) {
          onError(err instanceof Error ? err : new Error('TD-1S read failed'))
        }
      }
    })()
  }

  async stop() {
    this.abort?.abort()
    this.abort = null
    const port = this.port
    this.port = null
    if (!port) return
    try {
      await port.close()
    } catch {
      /* ignore */
    }
  }
}
