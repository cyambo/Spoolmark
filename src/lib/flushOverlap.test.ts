import assert from 'node:assert/strict'
import * as THREE from 'three'
import type { Sticker } from '../types'
import { countFlushOverlaps } from './flushOverlap'
import { projectStickerField } from './stickerProjection'
import type { ResolvedStackLayer, StackLayerCell } from './stickerStack'

function flush(id: string, x: number): Sticker {
  return {
    id,
    name: id,
    imageDataUrl: 'data:,',
    position: [x, 0, 0],
    normal: [0, 0, 1],
    rotation: 0,
    width: 10,
    height: 10,
    mode: 'inset',
    raiseMm: 0.4,
    shellMm: 0.4,
    maxColors: 4,
  }
}

const slab = new THREE.BoxGeometry(60, 60, 4, 30, 30, 1)
slab.translate(0, 0, -2) // top face at z = 0
const GRID = 10

function layer(sticker: Sticker): ResolvedStackLayer {
  const field = projectStickerField(slab, sticker, GRID, GRID)
  const cells = Array.from({ length: GRID * GRID }, () => ({ alpha: 255 }) as StackLayerCell)
  return { sticker, field, mixes: [], cells, lifts: new Float32Array(GRID * GRID) }
}

const lower = flush('lower', 0)
const lowerLayer = { id: 'lower', name: 'Lower', layer: layer(lower) }

// Half on top of the lower sticker: about half its cells overlap.
{
  const upper = layer(flush('upper', 5))
  const r = countFlushOverlaps({ field: upper.field, printed: () => true }, [lowerLayer])
  assert.equal(r.printedCells, GRID * GRID)
  assert.equal(r.overlaps.length, 1)
  assert.equal(r.overlaps[0]!.name, 'Lower')
  assert.ok(r.overlaps[0]!.cells >= 40 && r.overlaps[0]!.cells <= 70, `cells ${r.overlaps[0]!.cells}`)
}

// Edge to edge: touching isn't overlapping.
{
  const upper = layer(flush('beside', 10))
  const r = countFlushOverlaps({ field: upper.field, printed: () => true }, [lowerLayer])
  assert.equal(r.overlaps.length, 0)
}

// Far apart: nothing.
{
  const upper = layer(flush('far', 25))
  const r = countFlushOverlaps({ field: upper.field, printed: () => true }, [lowerLayer])
  assert.equal(r.overlaps.length, 0)
}

console.log('flushOverlap.test.ts: ok')
