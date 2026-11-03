import { describe, expect, it } from 'vitest'
import * as THREE from 'three'
import { computeMeshVolume } from 'three-bvh-csg'
import { csgSubtract, csgUnion } from './csg'
import { buildSilhouetteFromMask, BOOLEAN_OVERSHOOT } from './stickerBoolean'

describe('boolean CSG', () => {
  it('subtracts a through-hole from a cube', () => {
    const cube = new THREE.BoxGeometry(2, 2, 2)
    const hole = new THREE.BoxGeometry(2.4, 0.8, 0.8)
    const cut = csgSubtract(cube, hole)
    const volume = computeMeshVolume(cut)
    expect(volume).toBeLessThan(7.4)
    expect(volume).toBeGreaterThan(4.5)
    cube.dispose()
    hole.dispose()
    cut.dispose()
  })

  it('unions two overlapping cubes into a larger solid', () => {
    const a = new THREE.BoxGeometry(2, 2, 2)
    const b = new THREE.BoxGeometry(2, 2, 2)
    const matrix = new THREE.Matrix4().makeTranslation(1, 0, 0)
    const united = csgUnion(a, b, matrix)
    const volume = computeMeshVolume(united)
    expect(volume).toBeGreaterThan(8.5)
    expect(volume).toBeLessThan(16.1)
    a.dispose()
    b.dispose()
    united.dispose()
  })

  it('builds a silhouette prism from an opaque mask', () => {
    const cells = Array.from({ length: 4 }, (_, i) => ({ alpha: i === 0 ? 0 : 255 }))
    const geom = buildSilhouetteFromMask(cells, 2, 2, 10, 10, -0.3, BOOLEAN_OVERSHOOT)
    expect(geom).not.toBeNull()
    geom!.computeBoundingBox()
    const size = new THREE.Vector3()
    geom!.boundingBox!.getSize(size)
    expect(size.z).toBeCloseTo(0.3 + BOOLEAN_OVERSHOOT, 4)
    expect(size.x).toBeGreaterThan(4)
    geom!.dispose()
  })

  it('uses a single plate when the mask is fully opaque', () => {
    const cells = Array.from({ length: 4 }, () => ({ alpha: 255 }))
    const geom = buildSilhouetteFromMask(cells, 2, 2, 10, 8, -0.5, 0.5)
    expect(geom).not.toBeNull()
    geom!.computeBoundingBox()
    const size = new THREE.Vector3()
    geom!.boundingBox!.getSize(size)
    expect(size.x).toBeCloseTo(10, 4)
    expect(size.y).toBeCloseTo(8, 4)
    expect(size.z).toBeCloseTo(1, 4)
    geom!.dispose()
  })
})
