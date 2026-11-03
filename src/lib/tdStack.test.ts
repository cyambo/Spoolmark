import { describe, expect, it } from 'vitest'
import { colorDistance, hexToRgb } from './color'
import {
  blendLayer,
  compactRuns,
  effectiveTd,
  layerOpacity,
  predictColor,
  solveStack,
  transmission,
} from './tdStack'
import { createFilament } from './filamentLibrary'

describe('HueForge-style TD stacking', () => {
  it('defines TD as the thickness that leaves 5% transmission', () => {
    expect(transmission(4, 4)).toBeCloseTo(0.05)
    expect(layerOpacity(4, 4)).toBeCloseTo(0.95)
    expect(layerOpacity(0, 4)).toBe(0)
    expect(transmission(2, 4)).toBeCloseTo(Math.sqrt(0.05))
  })

  it('uses the measured TD for both lighting modes', () => {
    expect(effectiveTd(5, 'back')).toBe(5)
    expect(effectiveTd(5, 'front')).toBe(5)
    expect(effectiveTd(undefined)).toBe(4)
  })

  it('lets a translucent layer show the color below', () => {
    const mixed = blendLayer(hexToRgb('#FFFFFF'), hexToRgb('#FF0000'), 0.08, 0.8, 'back')
    expect(mixed.r).toBeGreaterThan(240)
    expect(mixed.g).toBeGreaterThan(190)
  })

  it('uses a T² pass so front-lit layers hide more of the base', () => {
    const coat = hexToRgb('#C0392B')
    const back = blendLayer(hexToRgb('#FFFFFF'), coat, 0.2, 2, 'back')
    const front = blendLayer(hexToRgb('#FFFFFF'), coat, 0.2, 2, 'front')
    expect(front.g).toBeLessThan(back.g)
    expect(colorDistance(front, coat)).toBeLessThan(colorDistance(back, coat))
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
    expect(predicted.g).toBeLessThan(200)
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
