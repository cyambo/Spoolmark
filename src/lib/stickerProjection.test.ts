import { describe, expect, it } from 'vitest'
import * as THREE from 'three'
import { computeMeshVolume } from 'three-bvh-csg'
import {
  buildProjectedPatch,
  buildProjectedShell,
  projectStickerField,
} from './stickerProjection'

function cube() {
  const geometry = new THREE.BoxGeometry(20, 20, 20)
  geometry.computeVertexNormals()
  return geometry
}

describe('sticker projection', () => {
  it('covers a front face when the projector sits on it', () => {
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
      8,
      8,
    )
    expect(field.coverage).toBeGreaterThan(0.95)
    const patch = buildProjectedPatch(field, 0.05)
    expect(patch).not.toBeNull()
    patch!.computeBoundingBox()
    const size = new THREE.Vector3()
    patch!.boundingBox!.getSize(size)
    expect(size.x).toBeGreaterThan(6)
    expect(size.y).toBeGreaterThan(6)
    expect(size.z).toBeLessThan(1.2)
    geometry.dispose()
    patch!.dispose()
  })

  it('wraps onto a neighboring face when wrap angle allows it', () => {
    const geometry = cube()
    const tight = projectStickerField(
      geometry,
      {
        position: [9, 0, 10],
        normal: [0, 0, 1],
        rotation: 0,
        width: 8,
        height: 8,
        wrapDeg: 40,
      },
      10,
      10,
    )
    const wrap = projectStickerField(
      geometry,
      {
        position: [9, 0, 10],
        normal: [0, 0, 1],
        rotation: 0,
        width: 8,
        height: 8,
        wrapDeg: 120,
      },
      10,
      10,
    )
    expect(wrap.coverage).toBeGreaterThan(tight.coverage)
    expect(wrap.coverage).toBeGreaterThan(0.55)
    geometry.dispose()
  })

  it('builds a watertight shell with real volume', () => {
    const geometry = cube()
    const field = projectStickerField(
      geometry,
      {
        position: [0, 0, 10],
        normal: [0, 0, 1],
        rotation: 0,
        width: 8,
        height: 6,
        wrapDeg: 80,
      },
      6,
      6,
    )
    const shell = buildProjectedShell(field, -0.2, 0.6)
    expect(shell).not.toBeNull()
    const volume = computeMeshVolume(shell!)
    expect(volume).toBeGreaterThan(8)
    expect(volume).toBeLessThan(80)
    geometry.dispose()
    shell!.dispose()
  })

  it('leaves holes where the mask is transparent', () => {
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
      2,
      2,
    )
    const mask = [{ alpha: 255 }, { alpha: 0 }, { alpha: 255 }, { alpha: 0 }]
    const patch = buildProjectedPatch(field, 0.04, mask)
    expect(patch).not.toBeNull()
    const index = patch!.getIndex()
    expect(index && index.count).toBe(12)
    geometry.dispose()
    patch!.dispose()
  })
})
