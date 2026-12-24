import assert from 'node:assert/strict'
import { claimAutosave, keepStorage, type Locks } from './autosaveOwner'

const tick = () => new Promise((r) => setTimeout(r, 0))

/** One exclusive lock with a queue; `close` is what closing a tab does to it. */
function fakeBrowser() {
  let holder: number | null = null
  const queue: { tab: number; run: () => void }[] = []
  const next = () => {
    holder = null
    queue.shift()?.run()
  }
  return {
    tab(id: number): Locks {
      return {
        request(_name, options, callback) {
          const run = () => {
            holder = id
            void Promise.resolve(callback({})).then(next)
          }
          if (holder === null) run()
          else if (options.ifAvailable) callback(null)
          else queue.push({ tab: id, run })
          return Promise.resolve()
        },
      }
    },
    close: next,
  }
}

function open(browser: ReturnType<typeof fakeBrowser>, id: number, unchanged: () => boolean) {
  const seen: boolean[] = []
  claimAutosave(browser.tab(id), async () => unchanged(), (o) => seen.push(o))
  return seen
}

// The first tab writes and the second doesn't.
let browser = fakeBrowser()
const first = open(browser, 1, () => true)
let second = open(browser, 2, () => true)
assert.deepEqual(first, [true])
assert.deepEqual(second, [false])
// Nothing new was saved before the first closed, so the second takes over.
browser.close()
await tick()
assert.deepEqual(second, [false, true])

// The first tab saved after the second opened: the second must not replace it.
browser = fakeBrowser()
open(browser, 1, () => true)
second = open(browser, 2, () => false)
browser.close()
await tick()
assert.deepEqual(second, [false])
// It let go, so a tab opened now reads the newer work and writes.
assert.deepEqual(open(browser, 3, () => true), [true])

const without: boolean[] = []
claimAutosave(undefined, async () => true, (o) => without.push(o))
assert.deepEqual(without, [true])

let asked = 0
const persist = async () => (asked++, true)
await keepStorage({ persisted: async () => false, persist })
await keepStorage({ persisted: async () => true, persist })
await keepStorage(undefined)
await keepStorage({ persist: () => Promise.reject(new Error('no')) })
assert.equal(asked, 1)

console.log('autosaveOwner tests passed')
