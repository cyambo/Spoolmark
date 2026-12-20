import assert from 'node:assert/strict'
import { CMD, FrameParser, NotPn532Error, Pn532, commandFrame, responseFrame, type ByteLink } from './pn532'
import { SimulatedPn532 } from './testTags'

const hex = (b: Uint8Array) => Buffer.from(b).toString('hex')

// Frames as the PN532 User Manual (UM0701-02 §6.2.1) spells them.
{
  // GetFirmwareVersion: 00 00 FF 02 FE D4 02 2A 00.
  assert.equal(hex(commandFrame(CMD.getFirmwareVersion)), '0000ff02fed4022a00')
  // SAMConfiguration normal mode, timeout 0x14, IRQ: the frame every driver sends first.
  assert.equal(hex(commandFrame(CMD.samConfiguration, [0x01, 0x14, 0x01])), '0000ff05fbd4140114010200')
  assert.equal(hex(responseFrame(CMD.getFirmwareVersion, [0x32, 0x01, 0x06, 0x07])), '0000ff06fad50332010607e800')
}

// The parser finds frames in noise and in pieces, and drops bad checksums.
{
  const p = new FrameParser()
  const response = responseFrame(CMD.getFirmwareVersion, [0x32, 0x01, 0x06, 0x07])
  const bytes = [0x12, 0x34, 0x00, 0x00, 0xff, 0x00, 0xff, 0x00, ...response]
  for (const b of bytes) p.push([b])
  assert.deepEqual(p.next(), { type: 'ack' })
  const r = p.next()
  assert.equal(r?.type, 'response')
  assert.equal(r?.type === 'response' && r.cmd, 0x03)
  assert.equal(r?.type === 'response' && hex(r.data), '32010607')
  assert.equal(p.next(), null)

  const bad = responseFrame(CMD.getFirmwareVersion, [0x32])
  bad[bad.length - 2] ^= 0xff
  p.push(bad)
  p.push(responseFrame(CMD.samConfiguration))
  const ok = p.next()
  assert.equal(ok?.type === 'response' && ok.cmd, 0x15, 'a frame with a bad checksum is skipped')

  p.push([0x00, 0x00, 0xff, 0x01, 0xff, 0x7f, 0x81, 0x00])
  assert.deepEqual(p.next(), { type: 'error' })
}

// Against the simulated chip, split into 3-byte reads.
{
  const sim = new SimulatedPn532(null, { chunk: 3 })
  const chip = new Pn532(sim)
  await chip.wake()
  assert.deepEqual(await chip.firmwareVersion(), { ic: 0x32, version: 0x01, revision: 0x06 })
  assert.equal(await chip.findTag(), null, 'no tag: InListPassiveTarget finds none')
  assert.deepEqual(sim.commands, [CMD.samConfiguration, CMD.getFirmwareVersion, CMD.inListPassiveTarget])
}

// A port with something else on it: no ACK comes, or not a PN532 one.
{
  await assert.rejects(new Pn532(new SimulatedPn532(null, { silent: true })).firmwareVersion(), NotPn532Error)
  const garbage = new TextEncoder().encode('ok\r\nready\r\n')
  await assert.rejects(new Pn532(new SimulatedPn532(null, { garbage })).firmwareVersion(), NotPn532Error)
}

// A cancel stops a command that is waiting for the chip.
{
  const abort = new AbortController()
  const slow: ByteLink = {
    write: async () => {},
    read: async () => {
      await new Promise((r) => setTimeout(r, 10))
      return new Uint8Array()
    },
  }
  setTimeout(() => abort.abort(), 30)
  await assert.rejects(new Pn532(slow, abort.signal).firmwareVersion(), { name: 'AbortError' })
}

console.log('pn532: ok')
