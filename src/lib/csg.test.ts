import { describe, expect, it } from 'vitest'
import * as THREE from 'three'
import { computeMeshVolume } from 'three-bvh-csg'
import { csgSubtract, csgUnion } from './csg'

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
})
