/**
 * How many stickers' worth of work the shared caches keep. Showing or
 * exporting a model goes through its stickers from first to last, so a cache
 * with room for fewer than there are drops each one just before it is asked
 * for again, and nothing is ever reused. The room follows the longest list
 * seen, up to a limit for memory (a big sticker's cells are a few MB).
 */
const LEAST = 24
const MOST = 128
/** Beside the stickers themselves: the placing preview, and edits just undone. */
const SPARE = 8

let room = LEAST

export function makeRoomForStickers(count: number) {
  room = Math.max(room, Math.min(MOST, count + SPARE))
}

export const cacheRoom = () => room
