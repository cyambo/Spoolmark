/**
 * Bambu Lab spool tags: MIFARE Classic 1K chips whose sectors are locked with
 * keys derived from the chip's UID. The layout and the key derivation are the
 * ones the Bambu Research Group documents
 * (https://github.com/Bambu-Research-Group/RFID-Tag-Guide, BambuLabRfid.md and
 * deriveKeys.py): HKDF-SHA256 over the UID, with a fixed salt and the info
 * string "RFID-A\0", gives sixteen 6-byte A keys, one per sector.
 *
 * Spoolmark only reads a tag here, to fill in a filament: name, colour,
 * material and brand. It never writes one.
 */

/** HKDF salt from deriveKeys.py. */
const BAMBU_SALT = Uint8Array.from([
  0x9a, 0x75, 0x9c, 0xf2, 0xc4, 0xf7, 0xca, 0xff, 0x22, 0x2c, 0xb9, 0x76, 0x9b, 0x41, 0xbc, 0x96,
])
const BAMBU_INFO = new TextEncoder().encode('RFID-A\0')

/** The blocks Spoolmark reads: sectors 0–4 (blocks 0–19, trailers included). */
export const BAMBU_SECTORS = 5
export const BLOCK_SIZE = 16

/** The sixteen sector A keys for a tag's UID. */
export async function bambuSectorKeys(uid: Uint8Array): Promise<Uint8Array[]> {
  const subtle = globalThis.crypto?.subtle
  if (!subtle) throw new Error('This browser can’t derive Bambu Lab tag keys (no Web Crypto)')
  const key = await subtle.importKey('raw', uid as BufferSource, 'HKDF', false, ['deriveBits'])
  const bits = await subtle.deriveBits(
    { name: 'HKDF', hash: 'SHA-256', salt: BAMBU_SALT as BufferSource, info: BAMBU_INFO as BufferSource },
    key,
    16 * 6 * 8,
  )
  const all = new Uint8Array(bits)
  return Array.from({ length: 16 }, (_, i) => all.slice(i * 6, i * 6 + 6))
}

export interface BambuTagData {
  /** Block 1: "A00-K0", the variant (colour) id in Bambu's filament list. */
  variantId: string
  /** Block 1: "GFA00", the material id in Bambu's filament list. */
  materialId: string
  /** Block 2: "PLA". */
  filamentType: string
  /** Block 4: "PLA Basic". */
  detailedType: string
  /** Block 5: `#RRGGBB` (the tag's alpha byte is dropped). */
  color: string
  /** Block 16: a second colour for dual-colour filaments, else undefined. */
  secondColor?: string
  /** Block 5: net weight in grams, 0 when unknown. */
  weightGrams: number
  /** Block 5: filament diameter in mm. */
  diameter: number
  /** Block 6: hotend range in °C. */
  minHotend: number
  maxHotend: number
}

const hex2 = (n: number) => n.toString(16).padStart(2, '0').toUpperCase()

/** A block's ASCII text, up to its first NUL, trimmed. */
function blockText(bytes: Uint8Array): string {
  const end = bytes.indexOf(0)
  return String.fromCharCode(...(end < 0 ? bytes : bytes.subarray(0, end)))
    .replace(/[^\x20-\x7e]/g, '')
    .trim()
}

/**
 * The fields of a Bambu Lab tag from its blocks (at least 18 blocks of 16
 * bytes, from block 0). Numbers are little-endian. Throws when the blocks
 * don't look like a Bambu Lab tag.
 */
export function parseBambuBlocks(blocks: Uint8Array): BambuTagData {
  if (blocks.length < 18 * BLOCK_SIZE) throw new Error('The Bambu Lab tag data ends early')
  const block = (i: number) => blocks.subarray(i * BLOCK_SIZE, (i + 1) * BLOCK_SIZE)
  const view = (i: number) => new DataView(blocks.buffer, blocks.byteOffset + i * BLOCK_SIZE, BLOCK_SIZE)
  const filamentType = blockText(block(2))
  const materialId = blockText(block(1).subarray(8, 16))
  if (!filamentType || !/^GF/.test(materialId)) {
    throw new Error('This MIFARE Classic tag isn’t a Bambu Lab spool tag')
  }
  const b5 = block(5)
  const color = `#${hex2(b5[0]!)}${hex2(b5[1]!)}${hex2(b5[2]!)}`
  const b16 = block(16)
  // Format 2 holds extra colour info; its second colour is stored reversed (ABGR).
  const extra = view(16)
  const secondColor =
    extra.getUint16(0, true) === 2 && extra.getUint16(2, true) >= 2
      ? `#${hex2(b16[7]!)}${hex2(b16[6]!)}${hex2(b16[5]!)}`
      : undefined
  const v6 = view(6)
  return {
    variantId: blockText(block(1).subarray(0, 8)),
    materialId,
    filamentType,
    detailedType: blockText(block(4)) || filamentType,
    color,
    secondColor,
    weightGrams: view(5).getUint16(4, true),
    diameter: Math.round(view(5).getFloat32(8, true) * 100) / 100,
    maxHotend: v6.getUint16(8, true),
    minHotend: v6.getUint16(10, true),
  }
}
