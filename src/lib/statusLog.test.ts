import assert from 'node:assert/strict'
import { appendLog, statusReducer, type LogEntry } from './statusLog'

let log: LogEntry[] = []
log = appendLog(log, 'Loaded project', 1)
log = appendLog(log, 'Sticker moved', 2)
log = appendLog(log, 'Sticker moved', 3)
assert.deepEqual(log, [
  { id: 1, time: 1, text: 'Loaded project', count: 1 },
  { id: 2, time: 3, text: 'Sticker moved', count: 2 },
])

// Only repeats in a row merge: every other message stays, in order.
log = appendLog(log, 'Loaded project', 4)
assert.deepEqual(
  log.map((e) => [e.id, e.text]),
  [
    [1, 'Loaded project'],
    [2, 'Sticker moved'],
    [3, 'Loaded project'],
  ],
)

// Clearing the status line leaves the log.
const said = statusReducer({ status: null, log: [] }, 'Canceled')
const cleared = statusReducer(said, null)
assert.equal(cleared.status, null)
assert.equal(cleared.log, said.log)

console.log('statusLog: ok')
