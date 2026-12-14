/**
 * Transparent (alpha-masked) stickers and raise/emboss shells.
 */
import assert from 'node:assert/strict'
import * as THREE from 'three'
import { projectStickerField } from './stickerProjection'
import { buildProjectedShell, shellOffsets } from './stickerShell'
import { buildProjectedPreviewPatch } from './projectedStickers'
import { stickerDepthMm } from './stickerFrame'
import type { Sticker } from '../types'

function cube() {
  const geometry = new THREE.BoxGeometry(20, 20, 20)
  geometry.computeVertexNormals()
  return geometry
}

function sampleSticker(overrides: Partial<Sticker> = {}): Sticker {
  return {
    id: 't',
    name: 't',
    imageDataUrl: 'data:image/png;base64,',
    position: [0, 0, 10],
    normal: [0, 0, 1],
    rotation: 0,
    width: 10,
    height: 10,
    mode: 'raise',
    raiseMm: 0.4,
    shellMm: 0.2,
    maxColors: 8,
    wrapDeg: 80,
    ...overrides,
  }
}

/** Circle-like alpha: opaque disk in the middle, clear corners (like blue_circle.png). */
function circleAlphaMask(gridW: number, gridH: number, radius = 0.38): { alpha: number }[] {
  const mask: { alpha: number }[] = []
  for (let gy = 0; gy < gridH; gy++) {
    for (let gx = 0; gx < gridW; gx++) {
      const u = (gx + 0.5) / gridW - 0.5
      const v = (gy + 0.5) / gridH - 0.5
      mask.push({ alpha: Math.hypot(u, v) <= radius ? 255 : 0 })
    }
  }
  return mask
}

function extentAlong(geometry: THREE.BufferGeometry, axis: THREE.Vector3) {
  const pos = geometry.getAttribute('position')!
  let min = Infinity
  let max = -Infinity
  for (let i = 0; i < pos.count; i++) {
    const d = pos.getX(i) * axis.x + pos.getY(i) * axis.y + pos.getZ(i) * axis.z
    min = Math.min(min, d)
    max = Math.max(max, d)
  }
  return { min, max, span: max - min }
}

function testShellOffsetsRaiseVsColor() {
  const thin = shellOffsets({ mode: 'raise', raiseMm: 0.25, shellMm: 0.25 })
  const raise = shellOffsets({ mode: 'raise', raiseMm: 1.2, shellMm: 1.2 })
  assert.ok(thin.outer - thin.inner < 0.4, `thin ${thin.outer - thin.inner}`)
  assert.ok(raise.outer - raise.inner > 1.0, `raise thick ${raise.outer - raise.inner}`)
  assert.equal(raise.outer, 1.2)
  assert.ok(raise.inner < 0, 'On top overshoots into the mesh so it fuses')
  assert.equal(thin.inner, raise.inner)
  assert.equal(stickerDepthMm('raise', 1.2, 0.25), 1.2)
  // Old colour stickers kept their thickness in shellMm.
  assert.equal(stickerDepthMm('color', 1.2, 0.25), 0.25)
}

function testAlphaMaskDropsClearCells() {
  const geometry = cube()
  const field = projectStickerField(
    geometry,
    {
      position: [0, 0, 10],
      normal: [0, 0, 1],
      rotation: 0,
      width: 10,
      height: 10,
      wrapDeg: 80,
    },
    16,
    16,
  )
  assert.ok(field.coverage > 0.95)

  const full = buildProjectedShell(field, 0.02, 0.25)
  const masked = buildProjectedShell(field, 0.02, 0.25, circleAlphaMask(field.gridW, field.gridH))
  assert.ok(full && masked)

  const fullTris = (full!.getIndex()?.count ?? 0) / 3
  const maskTris = (masked!.getIndex()?.count ?? 0) / 3
  assert.ok(maskTris < fullTris * 0.75, `mask ${maskTris} should be leaner than full ${fullTris}`)
  assert.ok(maskTris > 40, `mask still has volume tris=${maskTris}`)

  // Clear corners of the sticker plane must not produce shell verts.
  const pos = masked!.getAttribute('position')!
  let cornerish = 0
  for (let i = 0; i < pos.count; i++) {
    if (Math.abs(pos.getX(i)) > 4.2 && Math.abs(pos.getY(i)) > 4.2) cornerish++
  }
  assert.equal(cornerish, 0, `transparent corners still extruded (${cornerish})`)

  geometry.dispose()
  full!.dispose()
  masked!.dispose()
}

function testRaiseShellIsThickerThanColor() {
  const geometry = cube()
  const field = projectStickerField(
    geometry,
    {
      position: [0, 0, 10],
      normal: [0, 0, 1],
      rotation: 0,
      width: 8,
      height: 8,
      wrapDeg: 80,
    },
    12,
    12,
  )
  const colorOff = shellOffsets({ mode: 'raise', raiseMm: 0.2, shellMm: 0.2 })
  const raiseOff = shellOffsets({ mode: 'raise', raiseMm: 1.5, shellMm: 1.5 })
  const colorShell = buildProjectedShell(field, colorOff.inner, colorOff.outer)
  const raiseShell = buildProjectedShell(field, raiseOff.inner, raiseOff.outer)
  assert.ok(colorShell && raiseShell)

  const axis = new THREE.Vector3(0, 0, 1)
  const c = extentAlong(colorShell!, axis)
  const r = extentAlong(raiseShell!, axis)
  assert.ok(r.span > c.span + 0.8, `raise span ${r.span} vs color ${c.span}`)
  assert.ok(r.max > 10.8, `raise should emboss outward max=${r.max}`)
  assert.ok(r.min < 10, `raise should overshoot slightly into surface min=${r.min}`)

  geometry.dispose()
  colorShell!.dispose()
  raiseShell!.dispose()
}

async function testPreviewShowsPrintedDepth() {
  // The viewer draws each shell as a solid (top plus side walls) as deep as it
  // prints: a 2 mm sticker stands 2 mm proud, a 0.2 mm one only its skin.
  const geometry = cube()
  const color = await buildProjectedPreviewPatch(geometry, sampleSticker({ raiseMm: 0.2, shellMm: 0.2 }))
  const raise = await buildProjectedPreviewPatch(geometry, sampleSticker({ raiseMm: 2, shellMm: 2 }))
  assert.ok(color && raise)
  const c = extentAlong(color!, new THREE.Vector3(0, 0, 1))
  const r = extentAlong(raise!, new THREE.Vector3(0, 0, 1))
  assert.ok(Math.abs(r.span - 2) < 0.1, `raise preview span ${r.span}`)
  assert.ok(c.span < 0.5, `color preview span ${c.span}`)
  geometry.dispose()
  color!.dispose()
  raise!.dispose()
}

function testAlphaMaskWithRaiseStillRespectsHole() {
  const geometry = cube()
  const field = projectStickerField(
    geometry,
    {
      position: [0, 0, 10],
      normal: [0, 0, 1],
      rotation: 0,
      width: 10,
      height: 10,
      wrapDeg: 80,
    },
    14,
    14,
  )
  const off = shellOffsets({ mode: 'raise', raiseMm: 1.0, shellMm: 0.2 })
  const shell = buildProjectedShell(field, off.inner, off.outer, circleAlphaMask(field.gridW, field.gridH, 0.35))
  assert.ok(shell)
  const pos = shell!.getAttribute('position')!
  let cornerish = 0
  for (let i = 0; i < pos.count; i++) {
    if (Math.abs(pos.getX(i)) > 4.0 && Math.abs(pos.getY(i)) > 4.0) cornerish++
  }
  assert.equal(cornerish, 0, `raise+alpha extruded clear corners (${cornerish})`)
  const span = extentAlong(shell!, new THREE.Vector3(0, 0, 1)).span
  assert.ok(span > 0.9, `raise emboss thickness ${span}`)
  geometry.dispose()
  shell!.dispose()
}

const tests: [string, () => void | Promise<void>][] = [
  ['shellOffsetsRaiseVsColor', testShellOffsetsRaiseVsColor],
  ['alphaMaskDropsClearCells', testAlphaMaskDropsClearCells],
  ['raiseShellIsThickerThanColor', testRaiseShellIsThickerThanColor],
  ['previewShowsPrintedDepth', testPreviewShowsPrintedDepth],
  ['alphaMaskWithRaiseStillRespectsHole', testAlphaMaskWithRaiseStillRespectsHole],
]

async function main() {
  let failed = 0
  for (const [name, fn] of tests) {
    try {
      await fn()
      console.log(`ok - ${name}`)
    } catch (err) {
      failed++
      console.error(`fail - ${name}`)
      console.error(err)
    }
  }
  if (failed) {
    console.error(`${failed} failed`)
    process.exit(1)
  }
  console.log(`All ${tests.length} passed`)
}
main()
