/**
 * One number for a cube of space, for the spatial hashes over sticker cells.
 * A text key per neighbor checked was most of the time those lookups took,
 * and most of the garbage they left behind.
 */

/** Grid steps either side of the origin; three coordinates stay exact integers. */
const HALF = 65536
const SPAN = HALF * 2

export function cellHash(x: number, y: number, z: number): number {
  return ((x + HALF) * SPAN + (y + HALF)) * SPAN + (z + HALF)
}
