import { describe, expect, it } from 'vitest'
import { hexToRgb } from './color'
import {
  blendLayer,
  compactRuns,
  effectiveTd,
  layerOpacity,
  predictColor,
  solveStack,
} from './tdStack'
import { createFilament } from './filamentLibrary'

describe('TD stacking', () => {
  it('treats thickness >= TD as fully opaque', () => {
    expect(layerOpacity(4, 4)).toBe(1)
    expect(layerOpacity(2, 4)).toBe(0.5)
    expect(layerOpacity(0, 4)).toBe(0)
  })

  it('scales TD down for front-lit blending', () => {
    expect(effectiveTd(5, 'back')).toBe(5)
    expect(effectiveTd(5, 'front')).toBeCloseTo(0.5)
  })

  it('lets a translucent layer show the color below', () => {
    const mixed = blendLayer(hexToRgb('#FFFFFF'), hexToRgb('#FF0000'), 0.08, 0.8)
    expect(mixed.r).toBeGreaterThan(240)
    expect(mixed.g).toBeGreaterThan(200)
  })

  it('compacts consecutive layers of the same filament', () => {
    expect(compactRuns([1, 1, 1, 0, 0], 0.08)).toEqual([
      { filamentIndex: 1, layers: 3, thicknessMm: 0.24 },
      { filamentIndex: 0, layers: 2, thicknessMm: 0.16 },
    ])
  })

  it('stacks a translucent red over white toward pink/red', () => {
    const white = createFilament({ name: 'White', color: '#F2F2F0', td: 6, source: 'manual' })
    const red = createFilament({ name: 'Red', color: '#C0392B', td: 1.2, source: 'manual' })
    const recipe = solveStack(
      hexToRgb('#C0392B'),
      hexToRgb('#F2F2F0'),
      [white, red],
      { layerHeightMm: 0.08, maxLayers: 8, lighting: 'front' },
    )
    expect(recipe.layerIndices.some((i) => i === 1)).toBe(true)
    const predicted = predictColor(
      hexToRgb('#F2F2F0'),
      recipe.layerIndices,
      [white, red],
      { layerHeightMm: 0.08, maxLayers: 8, lighting: 'front' },
    )
    expect(predicted.r).toBeGreaterThan(predicted.g)
    expect(predicted.g).toBeLessThan(180)
  })

  it('can leave the base uncovered when it is already the match', () => {
    const clay = createFilament({ name: 'Clay', color: '#C8B8A4', td: 4, source: 'manual' })
    const recipe = solveStack(
      hexToRgb('#C8B8A4'),
      hexToRgb('#C8B8A4'),
      [clay],
      { layerHeightMm: 0.08, maxLayers: 6, lighting: 'front' },
    )
    expect(recipe.layerIndices.length).toBe(0)
  })
})
