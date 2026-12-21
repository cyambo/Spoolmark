/**
 * Relief: an On top sticker's top follows the image's brightness. The shells
 * stay closed, white stands at the full Thickness and black at the base, and
 * the setting survives a project round trip.
 */
import assert from 'node:assert/strict'
import * as THREE from 'three'
import type { Sticker } from '../types'
import { assertManifold } from './manifold'
import { chamferForCells, shellsByMix } from './projectedStickers'
import { packProject, unpackProject } from './projectArchive'
import { parseProject, serializeProject } from './projectFile'
import {
  brightness,
  DEFAULT_RELIEF_BASE_MM,
  reliefHeightsFromRgba,
  reliefMapUrl,
  reliefRangeMm,
  reliefVertexDrops,
  stickerHasRelief,
  stickerReliefBaseMm,
} from './stickerRelief'
import { projectStickerField, shellOffsets } from './stickerProjection'
import { stickerReliefHeights } from './stickerStack'

function sampleSticker(overrides: Partial<Sticker> = {}): Sticker {
  return {
    id: 'a',
    name: 'a',
    imageDataUrl: 'data:,',
    position: [0, 0, 2],
    normal: [0, 0, 1],
    rotation: 0,
    width: 12,
    height: 12,
    mode: 'raise',
    raiseMm: 1,
    maxColors: 4,
    relief: { source: 'luminance' },
    ...overrides,
  }
}

function topZAt(geometry: THREE.BufferGeometry, x: number, y: number, tol = 1e-3): number {
  const p = geometry.getAttribute('position')
  let top = -Infinity
  for (let i = 0; i < p.count; i++) {
    if (Math.abs(p.getX(i) - x) < tol && Math.abs(p.getY(i) - y) < tol) top = Math.max(top, p.getZ(i))
  }
  return top
}

function testSettings() {
  assert.ok(stickerHasRelief(sampleSticker()))
  assert.ok(!stickerHasRelief(sampleSticker({ relief: undefined })))
  // Flush stickers stay flat: their top is the surface.
  assert.ok(!stickerHasRelief(sampleSticker({ mode: 'inset' })))
  assert.equal(stickerReliefBaseMm(sampleSticker()), DEFAULT_RELIEF_BASE_MM)
  assert.ok(Math.abs(reliefRangeMm(sampleSticker()) - 0.8) < 1e-9)
  // A base above the thickness leaves a sliver of range, never a negative one.
  const tall = sampleSticker({ relief: { source: 'luminance', baseMm: 5 } })
  assert.ok(stickerReliefBaseMm(tall) < tall.raiseMm)
  assert.ok(reliefRangeMm(tall) > 0)
  // A thin sticker with no room for a relief prints flat.
  assert.ok(!stickerHasRelief(sampleSticker({ raiseMm: 0.05 })))
}

function testHeights() {
  assert.ok(Math.abs(brightness(255, 255, 255) - 1) < 1e-9)
  assert.equal(brightness(0, 0, 0), 0)
  const rgba = Uint8ClampedArray.from([255, 255, 255, 255, 0, 0, 0, 255])
  const h = reliefHeightsFromRgba(rgba, 2, false)
  assert.ok(Math.abs(h[0]! - 1) < 1e-6 && h[1] === 0)
  const inverted = reliefHeightsFromRgba(rgba, 2, true)
  assert.ok(inverted[0] === 0 || Math.abs(inverted[0]!) < 1e-6)
  assert.ok(Math.abs(inverted[1]! - 1) < 1e-6)
}

function testVertexDrops() {
  // 2 × 1 cells: white then black. The middle vertices average the two.
  const drop = reliefVertexDrops({ gridW: 2, gridH: 1 }, [1, 0], [1, 1], 0.8)
  assert.equal(drop.length, 6)
  assert.ok(Math.abs(drop[0]!) < 1e-6, 'a white corner keeps the full height')
  assert.ok(Math.abs(drop[1]! - 0.4) < 1e-6, 'the seam is halfway')
  assert.ok(Math.abs(drop[2]! - 0.8) < 1e-6, 'a black corner drops the whole range')
  // Only printed cells count: the clear black cell doesn't pull the outline down.
  const edge = reliefVertexDrops({ gridW: 2, gridH: 1 }, [1, 0], [1, 0], 0.8, 'edge')
  assert.ok(Math.abs(edge[1]! - 0) < 1e-6)
  assert.ok(Math.abs(edge[2]! - 0.8) < 1e-6, 'a vertex of no printed cell sits at the base')
}

/** A 40 × 40 plate, top at z = 2; a 12 mm sticker on a 24-cell grid (0.5 mm cells). */
function testShell() {
  const sticker = sampleSticker()
  const plate = new THREE.BoxGeometry(40, 40, 4).toNonIndexed()
  plate.computeVertexNormals()
  const field = projectStickerField(plate, sticker, 24, 24)
  const n = 24 * 24
  // White on the left half, black on the right.
  const heights = new Float32Array(n)
  for (let gy = 0; gy < 24; gy++) for (let gx = 0; gx < 24; gx++) heights[gy * 24 + gx] = gx < 12 ? 1 : 0
  const all = new Int16Array(n).fill(0)
  const chamfer = chamferForCells(field, sticker, all, heights)!
  assert.equal(chamfer.side, 'outer')
  const { inner, outer } = shellOffsets(sticker)
  const shell = shellsByMix(field, all, null, inner, outer, chamfer).get(0)!
  assertManifold(shell)
  // The top at the left edge is the full thickness; at the right edge, the base.
  const left = topZAt(shell, -6, 0)
  const right = topZAt(shell, 6, 0)
  assert.ok(Math.abs(left - (2 + 1)) < 0.02, `white top ${left}`)
  assert.ok(Math.abs(right - (2 + DEFAULT_RELIEF_BASE_MM)) < 0.02, `black top ${right}`)
  // Without a relief map the same sticker is flat.
  assert.equal(chamferForCells(field, sampleSticker({ relief: undefined }), all, heights), null)
}

function testProjectRoundTrip() {
  const sticker = sampleSticker({ relief: { source: 'luminance', invert: true, baseMm: 0.3 } })
  const project = {
    slicerTarget: 'orca' as const,
    baseFilamentId: null,
    filaments: [],
    stickers: [sticker],
    modelName: null,
    modelDataUrl: null,
  }
  const back = parseProject(serializeProject(project)).stickers[0]!
  assert.deepEqual(back.relief, { source: 'luminance', invert: true, baseMm: 0.3 })
  const flat = parseProject(serializeProject({ ...project, stickers: [sampleSticker({ relief: undefined })] }))
  assert.equal(flat.stickers[0]!.relief, undefined)
}

const PNG = 'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg=='
const MAP_PNG = 'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAIAAAABCAYAAAD0In+KAAAAEklEQVR4nGP8z8Dwn4EBCBgBFgYCAFR2Pm0AAAAASUVORK5CYII='

/** A separate grayscale map, read at each cell's center, clear counts as black. */
function testMap() {
  const sticker = sampleSticker({ relief: { source: 'image', imageDataUrl: MAP_PNG } })
  assert.equal(reliefMapUrl(sticker), MAP_PNG)
  assert.ok(stickerHasRelief(sticker))
  // A map source with no image prints flat.
  assert.ok(!stickerHasRelief(sampleSticker({ relief: { source: 'image' } })))
  // 2 × 1 map: left white, right black (RGBA).
  const map = { width: 2, height: 1, data: Uint8ClampedArray.from([255, 255, 255, 255, 0, 0, 0, 255]) }
  // The sticker's own picture is all white: the map alone decides the heights.
  const picture = { width: 1, height: 1, data: Uint8ClampedArray.from([255, 255, 255, 255]) }
  const heights = stickerReliefHeights(sticker, picture, { gridW: 2, gridH: 1 }, map)!
  assert.ok(Math.abs(heights[0]! - 1) < 1e-6 && heights[1] === 0, `map heights ${[...heights]}`)
  const inverted = stickerReliefHeights(
    { ...sticker, relief: { ...sticker.relief!, invert: true } },
    picture,
    { gridW: 2, gridH: 1 },
    map,
  )!
  assert.ok(Math.abs(inverted[0]!) < 1e-6 && Math.abs(inverted[1]! - 1) < 1e-6)
  // Clear map pixels read as black.
  const clear = { width: 1, height: 1, data: Uint8ClampedArray.from([255, 255, 255, 0]) }
  assert.equal(stickerReliefHeights(sticker, picture, { gridW: 1, gridH: 1 }, clear)![0], 0)
  // Without the decoded map there are no heights.
  assert.equal(stickerReliefHeights(sticker, picture, { gridW: 2, gridH: 1 }, null), null)
}

/** The map is its own file in the .spoolmark zip, shared with an identical sticker image. */
function testMapArchive() {
  const sticker = sampleSticker({
    imageDataUrl: PNG,
    relief: { source: 'image', imageDataUrl: MAP_PNG, baseMm: 0.3 },
  })
  const project = {
    slicerTarget: 'orca' as const,
    baseFilamentId: null,
    filaments: [],
    stickers: [sticker],
    modelName: null,
    modelDataUrl: null,
  }
  const back = unpackProject(packProject(project)).stickers[0]!
  assert.equal(back.relief?.source, 'image')
  assert.equal(back.relief?.baseMm, 0.3)
  assert.equal(reliefMapUrl(back), MAP_PNG)
  assert.equal(back.imageDataUrl, PNG)
  // The autosave form keeps the map inline and reads it back too.
  const inline = parseProject(serializeProject(project)).stickers[0]!
  assert.equal(reliefMapUrl(inline), MAP_PNG)
  // A map source whose image is gone drops the whole relief.
  const lost = parseProject(
    serializeProject({ ...project, stickers: [{ ...sticker, relief: { source: 'image' } }] }),
  ).stickers[0]!
  assert.equal(lost.relief, undefined)
}

testSettings()
testMap()
testMapArchive()
testHeights()
testVertexDrops()
testShell()
testProjectRoundTrip()
console.log('stickerRelief.test.ts passed')
