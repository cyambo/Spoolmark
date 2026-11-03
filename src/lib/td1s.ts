/** BIQU / AJAX TD-1S USB ids from biqu-td1s */
export const TD1S_USB_VENDOR_ID = 0xe4b2
export const TD1S_USB_PRODUCT_ID = 0x0045
export const TD1S_BAUD = 115200

export interface Td1sMeasurement {
  td: number
  color: string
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

  return {
    td,
    color: `#${hex.toUpperCase()}`,
    raw: line,
  }
}

export function isWebSerialSupported(): boolean {
  return typeof navigator !== 'undefined' && !!navigator.serial
}

export async function requestTd1sPort(): Promise<SerialPort> {
  if (!navigator.serial) {
    throw new Error('Web Serial is not available in this browser. Use Chrome or Edge on desktop.')
  }
  return navigator.serial.requestPort({
    filters: [{ usbVendorId: TD1S_USB_VENDOR_ID, usbProductId: TD1S_USB_PRODUCT_ID }],
  })
}

/**
 * Open a TD-1S and wait for the next valid measurement (or timeout).
 */
export async function readTd1sOnce(
  port: SerialPort,
  timeoutMs = 30000,
): Promise<Td1sMeasurement> {
  await port.open({ baudRate: TD1S_BAUD })

  const readable = port.readable
  if (!readable) {
    await port.close()
    throw new Error('TD-1S port has no readable stream')
  }

  const reader = readable.getReader()
  const decoder = new TextDecoder()
  let buffer = ''
  const deadline = Date.now() + timeoutMs

  try {
    while (Date.now() < deadline) {
      const remaining = deadline - Date.now()
      const result = await Promise.race([
        reader.read(),
        new Promise<{ value?: Uint8Array; done: boolean }>((resolve) =>
          setTimeout(() => resolve({ done: false }), Math.min(500, remaining)),
        ),
      ])

      if (result.value && result.value.length) {
        buffer += decoder.decode(result.value, { stream: true })
        const lines = buffer.split(/\r?\n/)
        buffer = lines.pop() ?? ''
        for (const line of lines) {
          const parsed = parseTd1sMeasurement(line.trim())
          if (parsed) return parsed
        }
      }

      if (result.done) break
    }
    throw new Error('Timed out waiting for a TD-1S measurement. Insert filament and try again.')
  } finally {
    try {
      reader.releaseLock()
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
