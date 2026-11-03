import { describe, expect, it } from 'vitest'
import { DEFAULT_STICKER_PREFS, loadStickerPrefs, normalizeSticker } from './stickerDefaults'
import type { Sticker } from '../types'

describe('sticker defaults', () => {
  it('fills missing v2 fields', () => {
    const raw = {
      id: '1',
      name: 'Old',
      imageDataUrl: 'data:image/png;base64,xx',
      position: [0, 0, 0],
      normal: [0, 0, 1],
      rotation: 0,
      width: 10,
      height: 10,
      mode: 'color',
      raiseMm: 0.4,
      recessMm: 0.3,
      shellMm: 0.2,
      maxColors: 3,
    } as Sticker
    const next = normalizeSticker(raw)
    expect(next.matchMode).toBe('stack')
    expect(next.layerHeightMm).toBe(0.08)
    expect(next.lighting).toBe('front')
    expect(next.wrapDeg).toBe(80)
    expect(next.projectRes).toBe(20)
  })

  it('returns starter prefs when storage is empty', () => {
    const prefs = loadStickerPrefs()
    expect(prefs.matchMode).toBe(DEFAULT_STICKER_PREFS.matchMode)
  })
})
