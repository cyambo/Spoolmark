import { writeFileSync } from 'node:fs'
import { deflateSync } from 'node:zlib'
import { dirname, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'

const w = 64
const h = 64
const raw = Buffer.alloc((w * 3 + 1) * h)
for (let y = 0; y < h; y++) {
  const row = y * (w * 3 + 1)
  raw[row] = 0
  for (let x = 0; x < w; x++) {
    const o = row + 1 + x * 3
    const left = x < w / 2
    const top = y < h / 2
    if (top && left) {
      raw[o] = 192
      raw[o + 1] = 57
      raw[o + 2] = 43
    } else if (top && !left) {
      raw[o] = 36
      raw[o + 1] = 113
      raw[o + 2] = 163
    } else if (!top && left) {
      raw[o] = 26
      raw[o + 1] = 26
      raw[o + 2] = 26
    } else {
      raw[o] = 242
      raw[o + 1] = 242
      raw[o + 2] = 240
    }
  }
}

function chunk(type, data) {
  const typeBuf = Buffer.from(type, 'ascii')
  const len = Buffer.alloc(4)
  len.writeUInt32BE(data.length)
  const payload = Buffer.concat([typeBuf, data])
  const crcBuf = Buffer.alloc(4)
  crcBuf.writeUInt32BE(crc32(payload))
  return Buffer.concat([len, payload, crcBuf])
}

function crc32(buf) {
  let c = 0xffffffff
  for (const b of buf) {
    c ^= b
    for (let i = 0; i < 8; i++) c = (c >>> 1) ^ (0xedb88320 & -(c & 1))
  }
  return (c ^ 0xffffffff) >>> 0
}

const ihdr = Buffer.alloc(13)
ihdr.writeUInt32BE(w, 0)
ihdr.writeUInt32BE(h, 4)
ihdr[8] = 8
ihdr[9] = 2
const png = Buffer.concat([
  Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]),
  chunk('IHDR', ihdr),
  chunk('IDAT', deflateSync(raw)),
  chunk('IEND', Buffer.alloc(0)),
])

const out = resolve(dirname(fileURLToPath(import.meta.url)), '../public/sample-sticker.png')
writeFileSync(out, png)
console.log(`wrote ${out} (${png.length} bytes)`)
