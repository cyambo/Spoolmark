import { describe, expect, it } from 'vitest'
import { hexToRgb, nearestColorIndex, rgbToHex } from './color'

describe('color helpers', () => {
  it('round-trips hex', () => {
    expect(rgbToHex(hexToRgb('#c45c26'))).toBe('#C45C26')
    expect(rgbToHex(hexToRgb('#abc'))).toBe('#AABBCC')
  })

  it('picks the nearest palette swatch', () => {
    const palette = [hexToRgb('#FFFFFF'), hexToRgb('#000000'), hexToRgb('#FF0000')]
    expect(nearestColorIndex(hexToRgb('#111111'), palette)).toBe(1)
    expect(nearestColorIndex(hexToRgb('#EE0000'), palette)).toBe(2)
    expect(nearestColorIndex(hexToRgb('#FEFEFE'), palette)).toBe(0)
  })
})
