import assert from 'node:assert/strict'
import { zipSync } from 'fflate'
import { unzipLimited, ZipRefusedError, ZIP_LIMITS } from './zipLimits'
import { readProjectBytes } from './projectArchive'
import { parse3mf } from './load3mf'

const small = { entries: 3, entryBytes: 1000, totalBytes: 1500 }
const zeros = (n: number) => new Uint8Array(n)

// Within the limits, everything comes out.
assert.deepEqual(Object.keys(unzipLimited(zipSync({ a: zeros(1000), b: zeros(500) }), undefined, small)), ['a', 'b'])

// One entry, the total (deflated or stored) or the entry count over.
for (const zip of [
  zipSync({ a: zeros(1001) }),
  zipSync({ a: zeros(800), b: zeros(800) }),
  zipSync({ a: [zeros(1001), { level: 0 }] }),
  zipSync({ a: zeros(1), b: zeros(1), c: zeros(1), d: zeros(1) }),
]) {
  assert.throws(() => unzipLimited(zip, undefined, small), ZipRefusedError)
}

// Entries left out don't count towards the bytes.
assert.deepEqual(
  Object.keys(unzipLimited(zipSync({ a: zeros(5000), b: zeros(10) }), (f) => f.name === 'b', small)),
  ['b'],
)

/** Rewrites the uncompressed size the zip's directory gives for its first entry. */
function claimSize(zip: Uint8Array, size: number): Uint8Array {
  const out = zip.slice()
  const view = new DataView(out.buffer)
  let at = 0
  while (view.getUint32(at, true) !== 0x02014b50) at++
  view.setUint32(at + 24, size, true)
  return out
}

// An entry that understates its size gets no more memory than it claimed.
const liar = claimSize(zipSync({ a: zeros(100_000) }), 10)
let unpacked: Record<string, Uint8Array> = {}
try {
  unpacked = unzipLimited(liar, undefined, small)
} catch {
  // Refusing it outright is fine too.
}
assert.ok((unpacked.a?.length ?? 0) <= 10)

// Both readers refuse a zip that claims more than the real limit, and say why.
// (fflate itself refuses a claim over 1032 times the packed size, so the packed
// data is random bytes, long enough for this one.)
const noise = new Uint8Array(600_000)
for (let i = 0; i < noise.length; i += 65_536) crypto.getRandomValues(noise.subarray(i, i + 65_536))
const bomb = (name: string) => claimSize(zipSync({ [name]: noise }), ZIP_LIMITS.entryBytes + 1)
assert.throws(() => readProjectBytes(bomb('project.json')), ZipRefusedError)
assert.throws(() => parse3mf(bomb('3D/3dmodel.model')), ZipRefusedError)

/** A zip with entry `from` renamed to `to` (same length), as zipSync won't write two of one name. */
function rename(zip: Uint8Array, from: string, to: string): Uint8Array {
  const text = Buffer.from(zip).toString('latin1').replaceAll(from, to)
  return new Uint8Array(Buffer.from(text, 'latin1'))
}

// Two entries of one name are refused, even when the filter would skip them.
const twice = rename(zipSync({ 'one.txt': zeros(1), 'two.txt': zeros(1) }), 'two.txt', 'one.txt')
assert.throws(() => unzipLimited(twice), /same name/)
assert.throws(() => unzipLimited(twice, () => false), /same name/)
const project = zipSync({ 'project.json': zeros(1), 'project.jsox': zeros(1) })
assert.throws(() => readProjectBytes(rename(project, 'project.jsox', 'project.json')), /same name/)

// A 3MF reads part names without regard to case, so those clash too.
const model = zipSync({ '3D/3dmodel.model': zeros(1), '3d/3DMODEL.model': zeros(1) })
assert.throws(() => parse3mf(model), /same name/)

console.log('zipLimits tests passed')
