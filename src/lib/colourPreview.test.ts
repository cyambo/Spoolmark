import assert from 'node:assert/strict'
import { colourPreview } from './colourPreview'
import { NEW_STICKER_DEPTH_MM } from './stickerDefaults'
import { starterFilaments } from './starterFilaments'

const W = 256
/** A disk of one color on another, as the app reads an image. */
function disk(inside: number[], outside: number[]) {
  const data = new Uint8ClampedArray(W * W * 4)
  for (let y = 0; y < W; y++) {
    for (let x = 0; x < W; x++) {
      data.set([...(Math.hypot(x - 128, y - 128) < 70 ? inside : outside), 255], (y * W + x) * 4)
    }
  }
  return { width: W, height: W, data }
}

const filaments = starterFilaments()
const preview = (image: ReturnType<typeof disk>, maxColors: number) =>
  colourPreview({
    image,
    filaments,
    objectFilament: filaments[0]!,
    thicknessMm: NEW_STICKER_DEPTH_MM,
    widthMm: 18,
    heightMm: 18,
    cellMm: 0.2,
    nozzleMm: 0.4,
    settings: { maxColors, smoothing: 1, speckMm2: 0.32 },
    layers: Math.round(NEW_STICKER_DEPTH_MM / 0.2),
  })

async function main() {
  // Blue on green in white, black and red: a black disk with the filaments
  // alone, one flat gray once grays can be mixed. The second must say so.
  const image = disk([31, 79, 216], [31, 168, 74])
  const alone = await preview(image, 3)
  const mixed = await preview(image, 8)
  assert.equal(alone.shapesLost, false)
  assert.equal(mixed.shapesLost, true)
  assert.equal(mixed.clean, true, 'and yet it prints clean: that is why this is checked on its own')
  // A picture the filaments can make keeps its shapes at every setting.
  const plain = disk([26, 26, 26], [242, 242, 240])
  assert.equal((await preview(plain, 3)).shapesLost, false)
  assert.equal((await preview(plain, 8)).shapesLost, false)
  console.log('colourPreview tests passed')
}
void main()
