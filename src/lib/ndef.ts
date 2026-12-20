/**
 * NDEF on NFC Forum Type 2 tags (NTAG21x, MIFARE Ultralight): page 3 is the
 * capability container, and TLV blocks start at page 4. Used to read
 * OpenSpool (a JSON record) and OpenPrintTag records from a scanned tag.
 */

export interface NdefRecord {
  /** Type name format: 1 well-known, 2 MIME, 4 external… */
  tnf: number
  type: string
  payload: Uint8Array
}

/** The NDEF message in a Type 2 tag's memory (from page 0), or null when it has none. */
export function type2NdefMessage(memory: Uint8Array): Uint8Array | null {
  // Capability container: magic E1, version, data size / 8, access.
  if (memory.length < 16 || memory[12] !== 0xe1) return null
  let pos = 16
  while (pos < memory.length) {
    const tag = memory[pos++]!
    if (tag === 0x00) continue // NULL TLV: no length
    if (tag === 0xfe) return null // terminator before any message
    if (pos >= memory.length) return null
    let len = memory[pos++]!
    if (len === 0xff) {
      if (pos + 2 > memory.length) return null
      len = (memory[pos]! << 8) | memory[pos + 1]!
      pos += 2
    }
    if (tag === 0x03) return len && pos + len <= memory.length ? memory.subarray(pos, pos + len) : null
    pos += len
  }
  return null
}

/** The records of an NDEF message. Stops at the end of the bytes or the last record. */
export function ndefRecords(message: Uint8Array): NdefRecord[] {
  const out: NdefRecord[] = []
  const ascii = new TextDecoder()
  let pos = 0
  while (pos < message.length) {
    const flags = message[pos++]!
    if (pos >= message.length) break
    const typeLength = message[pos++]!
    let payloadLength: number
    if (flags & 0x10) {
      // Short record: one length byte.
      if (pos >= message.length) break
      payloadLength = message[pos++]!
    } else {
      if (pos + 4 > message.length) break
      payloadLength =
        ((message[pos]! << 24) | (message[pos + 1]! << 16) | (message[pos + 2]! << 8) | message[pos + 3]!) >>> 0
      pos += 4
    }
    const idLength = flags & 0x08 ? (message[pos++] ?? 0) : 0
    const type = ascii.decode(message.subarray(pos, pos + typeLength))
    pos += typeLength + idLength
    if (pos + payloadLength > message.length) break
    out.push({ tnf: flags & 0x07, type, payload: message.subarray(pos, pos + payloadLength) })
    pos += payloadLength
    if (flags & 0x40) break // ME: last record
  }
  return out
}
