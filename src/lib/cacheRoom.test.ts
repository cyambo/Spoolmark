import assert from 'node:assert/strict'
import { cacheRoom, makeRoomForStickers } from './cacheRoom'

// A few stickers fit in the least room.
assert.equal(cacheRoom(), 24)
makeRoomForStickers(3)
assert.equal(cacheRoom(), 24)
// A long list gets room for all of them and some spare, which stays.
makeRoomForStickers(60)
assert.equal(cacheRoom(), 68)
makeRoomForStickers(1)
assert.equal(cacheRoom(), 68)
// Memory has a limit.
makeRoomForStickers(1000)
assert.equal(cacheRoom(), 128)

console.log('cacheRoom tests passed')
