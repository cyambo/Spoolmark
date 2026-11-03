import { describe, expect, it } from 'vitest'
import * as THREE from 'three'
import { applyStickerBooleans, stickerNeedsBoolean } from './stickerBoolean'
import type { Sticker } from '../types'

function sticker(partial: Partial<Sticker>): Sticker {
  return {
    id: 's1',
    name: 'S',
    imageDataUrl: 'data:image/png;base64,xx',
    position: [0, 0, 10],
    normal: [0, 0, 1],
    rotation: 0,
    width: 8,
    height: 8,
    mode: 'color',
    raiseMm: 1.2,
    recessMm: 0.4,
    shellMm: 0.2,
    maxColors: 4,
    matchMode: 'nearest',
    layerHeightMm: 0.08,
    maxLayers: 8,
    lighting: 'front',
    wrapDeg: 80,
    projectRes: 12,
    ...partial,
  }
}

describe('sticker booleans', () => {
  it('does not CSG a raise into the base mesh', () => {
    expect(stickerNeedsBoolean(sticker({ mode: 'raise' }))).toBe(false)
    expect(stickerNeedsBoolean(sticker({ mode: 'recess' }))).toBe(true)
  })

  it('leaves the base unchanged for raise-only stickers', async () => {
    const geometry = new THREE.BoxGeometry(20, 20, 20)
    const before = geometry.getAttribute('position').count
    const result = await applyStickerBooleans(geometry, [sticker({ mode: 'raise' })])
    expect(result.operations).toBe(0)
    expect(result.geometry.getAttribute('position').count).toBe(before)
    geometry.dispose()
    result.geometry.dispose()
  })
})
