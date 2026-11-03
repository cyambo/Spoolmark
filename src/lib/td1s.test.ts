import { describe, expect, it } from 'vitest'
import { decodeSerialLines, parseTd1sMeasurement, SAMPLE_TD1S_LINE } from './td1s'

describe('parseTd1sMeasurement', () => {
  it('reads TD, hex, and RGB from a 6+ field CSV line', () => {
    const line = 'TD1S,1,2,3,4.25,c45c26'
    expect(parseTd1sMeasurement(line)).toEqual({
      td: 4.25,
      color: '#C45C26',
      red: 196,
      green: 92,
      blue: 38,
      raw: line,
    })
  })

  it('accepts a leading hash on the color field', () => {
    const line = 'x,x,x,x,12,#00AAff'
    expect(parseTd1sMeasurement(line)?.color).toBe('#00AAFF')
    expect(parseTd1sMeasurement(line)?.td).toBe(12)
    expect(parseTd1sMeasurement(line)?.blue).toBe(255)
  })

  it('parses the documented sample line', () => {
    expect(parseTd1sMeasurement(SAMPLE_TD1S_LINE)).toMatchObject({
      td: 1.4,
      color: '#C0392B',
    })
  })

  it('ignores control / incomplete lines', () => {
    expect(parseTd1sMeasurement('ready')).toBeNull()
    expect(parseTd1sMeasurement('a,b,c,d,not-a-number,FFFFFF')).toBeNull()
    expect(parseTd1sMeasurement('a,b,c,d,1,GGG')).toBeNull()
  })
})

describe('decodeSerialLines', () => {
  it('splits a byte stream on CRLF and yields measurements', async () => {
    const stream = new ReadableStream<Uint8Array>({
      start(controller) {
        const enc = new TextEncoder()
        controller.enqueue(enc.encode('ready\r\nTD1S,1,2,3,1.40,C0'))
        controller.enqueue(enc.encode('392B\n'))
        controller.close()
      },
    })
    const lines: string[] = []
    for await (const line of decodeSerialLines(stream)) lines.push(line)
    expect(lines).toEqual(['ready', SAMPLE_TD1S_LINE])
    expect(parseTd1sMeasurement(lines[1])?.td).toBeCloseTo(1.4)
  })
})
