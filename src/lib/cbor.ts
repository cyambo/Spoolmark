/**
 * The small part of CBOR (RFC 8949) that OpenPrintTag needs (openPrintTag.ts):
 * integers, floats, text and byte strings, arrays, maps, booleans and null.
 *
 * Decoding takes any well-formed item, definite or indefinite length, and
 * skips tags (their content is kept). Encoding writes what OpenPrintTag's
 * reference implementation writes: maps with their keys in canonical order,
 * containers optionally of indefinite length, integers and floats in their
 * shortest form.
 */

export type CborKey = number | string
export type CborValue =
  | number
  | string
  | boolean
  | null
  | undefined
  | Uint8Array
  | CborValue[]
  | Map<CborKey, CborValue>
  | CborRaw

/** Bytes that are already CBOR, written as they are (a field kept from another tag). */
export class CborRaw {
  readonly bytes: Uint8Array
  constructor(bytes: Uint8Array) {
    this.bytes = bytes
  }
}

/** Most nested containers read; real tags nest two deep. */
const MAX_DEPTH = 32

export class CborError extends Error {}

/** Decode one CBOR item starting at `offset`; `end` is the offset just after it. */
export function decodeCbor(bytes: Uint8Array, offset = 0): { value: CborValue; end: number } {
  let pos = offset
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength)
  const need = (n: number) => {
    if (pos + n > bytes.length) throw new CborError('CBOR data ends early')
  }
  const byte = () => {
    need(1)
    return bytes[pos++]!
  }
  /** The argument of an item head; null for indefinite length (info 31). */
  const argument = (info: number): number | null => {
    if (info < 24) return info
    if (info === 24) return byte()
    if (info === 25) {
      need(2)
      const v = view.getUint16(pos)
      pos += 2
      return v
    }
    if (info === 26) {
      need(4)
      const v = view.getUint32(pos)
      pos += 4
      return v
    }
    if (info === 27) {
      need(8)
      const v = view.getBigUint64(pos)
      pos += 8
      if (v > BigInt(Number.MAX_SAFE_INTEGER)) throw new CborError('CBOR integer too large')
      return Number(v)
    }
    if (info === 31) return null
    throw new CborError('Malformed CBOR')
  }
  const isBreak = () => {
    need(1)
    if (bytes[pos] === 0xff) {
      pos++
      return true
    }
    return false
  }
  const chunks = (major: number, info: number): Uint8Array => {
    const len = argument(info)
    if (len !== null) {
      need(len)
      const out = bytes.slice(pos, pos + len)
      pos += len
      return out
    }
    const parts: Uint8Array[] = []
    while (!isBreak()) {
      const head = byte()
      if (head >> 5 !== major || (head & 31) === 31) throw new CborError('Malformed CBOR string')
      parts.push(chunks(major, head & 31))
    }
    const out = new Uint8Array(parts.reduce((n, p) => n + p.length, 0))
    let at = 0
    for (const p of parts) {
      out.set(p, at)
      at += p.length
    }
    return out
  }
  const item = (depth: number): CborValue => {
    if (depth > MAX_DEPTH) throw new CborError('CBOR nested too deep')
    const head = byte()
    const major = head >> 5
    const info = head & 31
    switch (major) {
      case 0: {
        const n = argument(info)
        if (n === null) throw new CborError('Malformed CBOR')
        return n
      }
      case 1: {
        const n = argument(info)
        if (n === null) throw new CborError('Malformed CBOR')
        return -1 - n
      }
      case 2:
        return chunks(2, info)
      case 3:
        try {
          return new TextDecoder('utf-8', { fatal: true }).decode(chunks(3, info))
        } catch (e) {
          if (e instanceof CborError) throw e
          throw new CborError('CBOR text is not UTF-8')
        }
      case 4: {
        const len = argument(info)
        const out: CborValue[] = []
        if (len === null) while (!isBreak()) out.push(item(depth + 1))
        else for (let i = 0; i < len; i++) out.push(item(depth + 1))
        return out
      }
      case 5: {
        const len = argument(info)
        const out = new Map<CborKey, CborValue>()
        const entry = () => {
          const k = item(depth + 1)
          const v = item(depth + 1)
          // Keys other than integers and text (none in OpenPrintTag) are skipped.
          if (typeof k === 'number' || typeof k === 'string') out.set(k, v)
        }
        if (len === null) while (!isBreak()) entry()
        else for (let i = 0; i < len; i++) entry()
        return out
      }
      case 6:
        // A tag: keep what it tags.
        argument(info)
        return item(depth + 1)
      default: {
        if (info === 20) return false
        if (info === 21) return true
        if (info === 22) return null
        if (info === 23) return undefined
        if (info === 25) {
          need(2)
          const v = halfToNumber(view.getUint16(pos))
          pos += 2
          return v
        }
        if (info === 26) {
          need(4)
          const v = view.getFloat32(pos)
          pos += 4
          return v
        }
        if (info === 27) {
          need(8)
          const v = view.getFloat64(pos)
          pos += 8
          return v
        }
        if (info < 24) return undefined
        if (info === 24) {
          byte()
          return undefined
        }
        throw new CborError('Malformed CBOR')
      }
    }
  }
  const value = item(0)
  return { value, end: pos }
}

function halfToNumber(h: number): number {
  const sign = h & 0x8000 ? -1 : 1
  const exp = (h >> 10) & 0x1f
  const frac = h & 0x3ff
  if (exp === 0) return sign * frac * 2 ** -24
  if (exp === 31) return frac ? NaN : sign * Infinity
  return sign * (1 + frac / 1024) * 2 ** (exp - 15)
}

/** The nearest half-precision value (round to nearest even), or null if out of range. */
function toHalf(x: number): { bits: number; value: number } | null {
  if (!Number.isFinite(x)) return null
  const a = Math.abs(x)
  if (a > 65504) return null
  const sign = x < 0 || Object.is(x, -0) ? 0x8000 : 0
  if (a < 2 ** -14) {
    // Subnormal: steps of 2^-24.
    const frac = roundEven(a / 2 ** -24)
    const bits = sign | frac
    return { bits, value: halfToNumber(bits) }
  }
  let exp = Math.floor(Math.log2(a))
  // log2 can be off by one at powers of two.
  if (2 ** exp > a) exp--
  if (2 ** (exp + 1) <= a) exp++
  let frac = roundEven((a / 2 ** exp - 1) * 1024)
  if (frac === 1024) {
    frac = 0
    exp++
  }
  if (exp > 15) return null
  const bits = sign | ((exp + 15) << 10) | frac
  return { bits, value: halfToNumber(bits) }
}

function roundEven(x: number): number {
  const f = Math.floor(x)
  const d = x - f
  if (d > 0.5) return f + 1
  if (d < 0.5) return f
  return f % 2 === 0 ? f : f + 1
}

/**
 * How OpenPrintTag's reference implementation stores a number field: whole
 * numbers as integers, others as the smallest float (half, single, double)
 * within 0.001 of the value. Its readers round to 3 decimals.
 */
export function compactNumber(x: number): { kind: 'int' } | { kind: 'half'; bits: number } | { kind: 'single' } | { kind: 'double' } {
  if (Number.isInteger(x)) return { kind: 'int' }
  const half = toHalf(x)
  if (half && Math.abs(x - half.value) < 0.001) return { kind: 'half', bits: half.bits }
  if (Math.abs(x - Math.fround(x)) < 0.001) return { kind: 'single' }
  return { kind: 'double' }
}

class Writer {
  private buf = new Uint8Array(256)
  length = 0
  private grow(n: number) {
    if (this.length + n <= this.buf.length) return
    const next = new Uint8Array(Math.max(this.buf.length * 2, this.length + n))
    next.set(this.buf.subarray(0, this.length))
    this.buf = next
  }
  bytes(b: ArrayLike<number>) {
    this.grow(b.length)
    this.buf.set(b, this.length)
    this.length += b.length
  }
  head(major: number, n: number) {
    const m = major << 5
    if (n < 24) this.bytes([m | n])
    else if (n < 0x100) this.bytes([m | 24, n])
    else if (n < 0x10000) this.bytes([m | 25, n >> 8, n & 0xff])
    else if (n < 0x100000000) this.bytes([m | 26, n >>> 24, (n >> 16) & 0xff, (n >> 8) & 0xff, n & 0xff])
    else {
      const b = new Uint8Array(9)
      b[0] = m | 27
      new DataView(b.buffer).setBigUint64(1, BigInt(n))
      this.bytes(b)
    }
  }
  result() {
    return this.buf.slice(0, this.length)
  }
}

export interface CborEncodeOptions {
  /** Write arrays and maps as indefinite-length containers (OpenPrintTag's main and aux sections). */
  indefinite?: boolean
}

/** Map keys in canonical order: integers before text, shorter encodings first. */
function compareKeys(a: CborKey, b: CborKey): number {
  const enc = (k: CborKey) => encodeCbor(k)
  const x = enc(a)
  const y = enc(b)
  if (x.length !== y.length) return x.length - y.length
  for (let i = 0; i < x.length; i++) if (x[i] !== y[i]) return x[i]! - y[i]!
  return 0
}

export function encodeCbor(value: CborValue, options: CborEncodeOptions = {}): Uint8Array {
  const w = new Writer()
  const put = (v: CborValue) => {
    if (v instanceof CborRaw) return w.bytes(v.bytes)
    if (v === false) return w.bytes([0xf4])
    if (v === true) return w.bytes([0xf5])
    if (v === null) return w.bytes([0xf6])
    if (v === undefined) return w.bytes([0xf7])
    if (typeof v === 'number') {
      if (Number.isInteger(v) && Number.isSafeInteger(v)) {
        if (v >= 0) w.head(0, v)
        else w.head(1, -1 - v)
        return
      }
      const c = compactNumber(v)
      if (c.kind === 'half') return w.bytes([0xf9, c.bits >> 8, c.bits & 0xff])
      const b = new Uint8Array(c.kind === 'single' ? 5 : 9)
      const view = new DataView(b.buffer)
      if (c.kind === 'single') {
        b[0] = 0xfa
        view.setFloat32(1, v)
      } else {
        b[0] = 0xfb
        view.setFloat64(1, v)
      }
      return w.bytes(b)
    }
    if (typeof v === 'string') {
      const b = new TextEncoder().encode(v)
      w.head(3, b.length)
      return w.bytes(b)
    }
    if (v instanceof Uint8Array) {
      w.head(2, v.length)
      return w.bytes(v)
    }
    if (Array.isArray(v)) {
      if (options.indefinite) w.bytes([0x9f])
      else w.head(4, v.length)
      for (const x of v) put(x)
      if (options.indefinite) w.bytes([0xff])
      return
    }
    const entries = [...v.entries()].filter(([, x]) => x !== undefined).sort(([a], [b]) => compareKeys(a, b))
    if (options.indefinite) w.bytes([0xbf])
    else w.head(5, entries.length)
    for (const [k, x] of entries) {
      put(k)
      put(x)
    }
    if (options.indefinite) w.bytes([0xff])
  }
  put(value)
  return w.result()
}
