import assert from 'node:assert/strict'
import { serialLink } from './tagScanner'

// A cancel starts the release and the scan's cleanup calls it again: the second
// call must wait for the first, or port.close() runs while the streams are locked.
const events: string[] = []
const reader = {
  cancel: async () => {
    await new Promise((r) => setTimeout(r, 20))
    events.push('cancel')
  },
  releaseLock: () => events.push('releaseReader'),
  read: () => new Promise(() => {}),
} as unknown as ReadableStreamDefaultReader<Uint8Array>
const writer = {
  close: async () => void events.push('close'),
  releaseLock: () => events.push('releaseWriter'),
  write: async () => {},
} as unknown as WritableStreamDefaultWriter<Uint8Array>

const link = serialLink(reader, writer)
const first = link.release()
await link.release()
assert.deepEqual(events, ['cancel', 'releaseReader', 'close', 'releaseWriter'], 'second release waits for the first')
await first
assert.equal(events.length, 4, 'released once')
console.log('tagScanner.test.ts ok')
