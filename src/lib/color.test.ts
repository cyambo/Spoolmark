import { describe, expect, it } from 'vitest'
import {
  colorDistance,
  hexToRgb,
  linearToSrgb,
  nearestColorIndex,
  rgbToHex,
  rgbToLab,
  srgbToLinear,
} from './color'

describe('color helpers', () => {
  it('round-trips hex', () => {
    expect(rgbToHex(hexToRgb('#c45c26'))).toBe('#C45C26')
    expect(rgbToHex(hexToRgb('#abc'))).toBe('#AABBCC')
  })

  it('converts sRGB to linear light and back', () => {
    expect(srgbToLinear(0)).toBeCloseTo(0)
    expect(srgbToLinear(255)).toBeCloseTo(1)
    expect(linearToSrgb(1)).toBeCloseTo(255)
    expect(linearToSrgb(srgbToLinear(128))).toBeCloseTo(128, 0)
  })

  it('places similar reds closer in Lab than a green', () => {
    const dRed = colorDistance(hexToRgb('#C0392B'), hexToRgb('#E74C3C'))
    const dGreen = colorDistance(hexToRgb('#C0392B'), hexToRgb('#27AE60'))
    expect(dRed).toBeLessThan(dGreen)
    expect(rgbToLab(hexToRgb('#FFFFFF')).l).toBeGreaterThan(90)
    expect(rgbToLab(hexToRgb('#000000')).l).toBeLessThan(5)
  })

  it('picks the nearest palette swatch', () => {
    const palette = [hexToRgb('#FFFFFF'), hexToRgb('#000000'), hexToRgb('#FF0000')]
    expect(nearestColorIndex(hexToRgb('#111111'), palette)).toBe(1)
    expect(nearestColorIndex(hexToRgb('#EE0000'), palette)).toBe(2)
    expect(nearestColorIndex(hexToRgb('#FEFEFE'), palette)).toBe(0)
  })
})
