import { describe, expect, it } from 'vitest'
import { parseTd1sMeasurement } from './td1s'

describe('parseTd1sMeasurement', () => {
  it('reads TD and hex from a 6+ field CSV line', () => {
    const line = 'TD1S,1,2,3,4.25,c45c26'
    expect(parseTd1sMeasurement(line)).toEqual({
      td: 4.25,
      color: '#C45C26',
      raw: line,
    })
  })

  it('accepts a leading hash on the color field', () => {
    const line = 'x,x,x,x,12,#00AAff'
    expect(parseTd1sMeasurement(line)?.color).toBe('#00AAFF')
    expect(parseTd1sMeasurement(line)?.td).toBe(12)
  })

  it('ignores control / incomplete lines', () => {
    expect(parseTd1sMeasurement('ready')).toBeNull()
    expect(parseTd1sMeasurement('a,b,c,d,not-a-number,FFFFFF')).toBeNull()
    expect(parseTd1sMeasurement('a,b,c,d,1,GGG')).toBeNull()
  })
})
