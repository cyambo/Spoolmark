import assert from 'node:assert/strict'
import { MAX_RECENT_PROJECTS, sortRecent } from './recentProjects'

assert.equal(MAX_RECENT_PROJECTS, 10)

const at = (i: number) => ({ name: `p${i}.spoolmark`, usedAt: i })

assert.deepEqual(sortRecent([]), { kept: [], dropped: [] })
assert.deepEqual(sortRecent([at(1), at(3), at(2)]).kept, [at(3), at(2), at(1)])

// Past ten, the oldest go.
const many = sortRecent(Array.from({ length: 12 }, (_, i) => at(i)))
assert.equal(many.kept.length, 10)
assert.equal(many.kept[0].name, 'p11.spoolmark')
assert.deepEqual(many.dropped, ['p1.spoolmark', 'p0.spoolmark'])

console.log('recentProjects ok')
