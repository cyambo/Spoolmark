import { describe, expect, it } from 'vitest'
import * as THREE from 'three'
import { computeMeshVolume } from 'three-bvh-csg'
import { buildDecalPatch, buildDecalShell, buildRaisedDecal } from './stickerDecal'
import {
  buildProjectedPatch,
  buildProjectedShell,
  buildStickerDisplay,
  ensureBoundsTree,
  projectStickerField,
} from './stickerProjection'
import { twistedSpiralCylinder } from './sampleSpiral'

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

  it('follows a sphere instead of staying planar', () => {
    const geometry = new THREE.SphereGeometry(10, 32, 24)
    geometry.computeVertexNormals()
    const field = projectStickerField(
      geometry,
      {
        position: [0, 0, 10],
        normal: [0, 0, 1],
        rotation: 0,
        width: 14,
        height: 14,
        wrapDeg: 90,
      },
      16,
      16,
    )
    expect(field.coverage).toBeGreaterThan(0.85)
    const zs = field.hits.filter((h): h is NonNullable<typeof h> => !!h).map((h) => h.point.z)
    const drop = Math.max(...zs) - Math.min(...zs)
    expect(drop).toBeGreaterThan(2.2)
    const patch = buildProjectedPatch(field, 0.04)
    expect(patch).not.toBeNull()
    const volume = computeMeshVolume(buildProjectedShell(field, -0.15, 0.45)!)
    expect(volume).toBeGreaterThan(10)
    geometry.dispose()
    patch!.dispose()
  })

  it('wraps around a torus tube when the cone is wide enough', () => {
    const geometry = new THREE.TorusGeometry(10, 3.2, 24, 48)
    geometry.computeVertexNormals()
    const pose = {
      position: [13.2, 0, 0] as [number, number, number],
      normal: [1, 0, 0] as [number, number, number],
      rotation: 0,
      width: 12,
      height: 10,
    }
    const tight = projectStickerField(geometry, { ...pose, wrapDeg: 45 }, 18, 14)
    const wrap = projectStickerField(geometry, { ...pose, wrapDeg: 130 }, 18, 14)
    expect(wrap.coverage).toBeGreaterThan(tight.coverage)
    expect(wrap.coverage).toBeGreaterThan(0.6)
    const xs = wrap.hits.filter((h): h is NonNullable<typeof h> => !!h).map((h) => h.point.x)
    expect(Math.max(...xs) - Math.min(...xs)).toBeGreaterThan(2)
    geometry.dispose()
  })

  it('does not cap the hole of a torus from the outer equator', () => {
    const geometry = new THREE.TorusGeometry(10, 3.2, 24, 48)
    geometry.computeVertexNormals()
    const field = projectStickerField(
      geometry,
      {
        position: [13.2, 0, 0],
        normal: [1, 0, 0],
        rotation: 0,
        width: 28,
        height: 18,
        wrapDeg: 140,
      },
      24,
      16,
    )
    const hits = field.hits.filter((h): h is NonNullable<typeof h> => !!h)
    expect(hits.length).toBeGreaterThan(20)
    expect(Math.min(...hits.map((h) => h.point.x))).toBeGreaterThan(0)

    const patch = buildProjectedPatch(field, 0.04)
    expect(patch).not.toBeNull()
    const pos = patch!.getAttribute('position')
    let holeVerts = 0
    for (let i = 0; i < pos.count; i++) {
      const radial = Math.hypot(pos.getX(i), pos.getY(i))
      if (radial < 6.5 && Math.abs(pos.getZ(i)) < 1.5) holeVerts += 1
    }
    expect(holeVerts).toBe(0)
    geometry.dispose()
    patch!.dispose()
  })

  it('does not membrane over a torus aperture from above', () => {
    const geometry = new THREE.TorusGeometry(10, 3.2, 24, 48)
    geometry.computeVertexNormals()
    const field = projectStickerField(
      geometry,
      {
        position: [10, 0, 3.2],
        normal: [0, 0, 1],
        rotation: 0,
        width: 28,
        height: 28,
        wrapDeg: 140,
      },
      24,
      24,
    )
    const patch = buildProjectedPatch(field, 0.04)
    expect(patch).not.toBeNull()
    const pos = patch!.getAttribute('position')
    expect(pos.count).toBeGreaterThan(20)
    let holeVerts = 0
    for (let i = 0; i < pos.count; i++) {
      const radial = Math.hypot(pos.getX(i), pos.getY(i))
      if (radial < 6.2 && Math.abs(pos.getZ(i)) < 1.2) holeVerts += 1
    }
    expect(holeVerts).toBe(0)
    geometry.dispose()
    patch!.dispose()
  })

  it('stamps a clean decal on a cube face', () => {
    const geometry = cube()
    const patch = buildDecalPatch(
      geometry,
      {
        position: [0, 0, 10],
        normal: [0, 0, 1],
        rotation: 0,
        width: 8,
        height: 8,
        wrapDeg: 80,
      },
      0.05,
    )
    expect(patch).not.toBeNull()
    patch!.computeBoundingBox()
    const size = new THREE.Vector3()
    patch!.boundingBox!.getSize(size)
    expect(size.x).toBeGreaterThan(7.4)
    expect(size.y).toBeGreaterThan(7.4)
    expect(size.z).toBeLessThan(0.25)
    const shell = buildDecalShell(
      geometry,
      {
        position: [0, 0, 10],
        normal: [0, 0, 1],
        rotation: 0,
        width: 8,
        height: 6,
        wrapDeg: 80,
      },
      -0.2,
      0.6,
    )
    expect(computeMeshVolume(shell!)).toBeGreaterThan(8)
    geometry.dispose()
    patch!.dispose()
    shell!.dispose()
  })

  it('follows a sphere with the model triangles', () => {
    const geometry = new THREE.SphereGeometry(10, 32, 24)
    geometry.computeVertexNormals()
    const patch = buildDecalPatch(
      geometry,
      {
        position: [0, 0, 10],
        normal: [0, 0, 1],
        rotation: 0,
        width: 14,
        height: 14,
        wrapDeg: 90,
      },
      0.04,
    )
    expect(patch).not.toBeNull()
    const pos = patch!.getAttribute('position')
    let minZ = Infinity
    let maxZ = -Infinity
    for (let i = 0; i < pos.count; i++) {
      minZ = Math.min(minZ, pos.getZ(i))
      maxZ = Math.max(maxZ, pos.getZ(i))
    }
    expect(maxZ - minZ).toBeGreaterThan(2.2)
    geometry.dispose()
    patch!.dispose()
  })

  it('stamps a clean decal on a torus tube without capping the hole', () => {
    const geometry = new THREE.TorusGeometry(10, 3.2, 24, 48)
    geometry.computeVertexNormals()
    const pose = {
      position: [13.2, 0, 0] as [number, number, number],
      normal: [1, 0, 0] as [number, number, number],
      rotation: 0,
      width: 10,
      height: 8,
      wrapDeg: 85,
    }
    const patch = buildDecalPatch(geometry, pose, 0.04)
    expect(patch).not.toBeNull()
    const pos = patch!.getAttribute('position')
    expect(pos.count).toBeGreaterThan(40)
    for (let i = 0; i < pos.count; i++) {
      const x = pos.getX(i)
      const y = pos.getY(i)
      const z = pos.getZ(i)
      const tube = Math.hypot(Math.hypot(x, y) - 10, z)
      expect(tube).toBeLessThan(4.2)
      expect(x).toBeGreaterThan(6)
      expect(Math.hypot(x, y)).toBeGreaterThan(6.5)
    }

    const wide = buildDecalPatch(
      geometry,
      {
        position: [10, 0, 3.2],
        normal: [0, 0, 1],
        rotation: 0,
        width: 28,
        height: 28,
        wrapDeg: 140,
      },
      0.04,
    )
    expect(wide).not.toBeNull()
    const widePos = wide!.getAttribute('position')
    let holeVerts = 0
    for (let i = 0; i < widePos.count; i++) {
      const radial = Math.hypot(widePos.getX(i), widePos.getY(i))
      if (radial < 6.2 && Math.abs(widePos.getZ(i)) < 1.2) holeVerts += 1
    }
    expect(holeVerts).toBe(0)
    geometry.dispose()
    patch!.dispose()
    wide!.dispose()
  })

  it('builds a raised torus shell that stays on the tube', () => {
    const geometry = new THREE.TorusGeometry(10, 3.2, 24, 48)
    geometry.computeVertexNormals()
    const shell = buildDecalShell(
      geometry,
      {
        position: [13.2, 0, 0],
        normal: [1, 0, 0],
        rotation: 0,
        width: 10,
        height: 8,
        wrapDeg: 85,
      },
      -0.06,
      1.8,
    )
    expect(shell).not.toBeNull()
    const volume = computeMeshVolume(shell!)
    expect(volume).toBeGreaterThan(0.4)
    expect(volume).toBeLessThan(160)
    const pos = shell!.getAttribute('position')
    for (let i = 0; i < pos.count; i++) {
      const x = pos.getX(i)
      const y = pos.getY(i)
      const z = pos.getZ(i)
      const tube = Math.hypot(Math.hypot(x, y) - 10, z)
      expect(tube).toBeLessThan(6)
      expect(Math.hypot(x, y)).toBeGreaterThan(5.5)
    }
    geometry.dispose()
    shell!.dispose()
  })

  it('raises a cube sticker as a cap plus rim, not a torn union', () => {
    const geometry = cube()
    const raised = buildRaisedDecal(
      geometry,
      {
        position: [0, 0, 10],
        normal: [0, 0, 1],
        rotation: 0,
        width: 8,
        height: 8,
        wrapDeg: 80,
      },
      -0.05,
      1.6,
    )
    expect(raised).not.toBeNull()
    raised!.computeBoundingBox()
    const size = new THREE.Vector3()
    raised!.boundingBox!.getSize(size)
    expect(size.x).toBeGreaterThan(7.4)
    expect(size.y).toBeGreaterThan(7.4)
    expect(size.z).toBeGreaterThan(1.4)
    expect(size.z).toBeLessThan(2.2)
    geometry.dispose()
    raised!.dispose()
  })

  it('maps a UV square onto a torus tube instead of a bow-tie frustum', () => {
    const geometry = new THREE.TorusGeometry(10, 3.2, 24, 48)
    geometry.computeVertexNormals()
    const field = projectStickerField(
      geometry,
      {
        position: [10, 0, 3.2],
        normal: [0, 0, 1],
        rotation: 0,
        width: 5,
        height: 5,
        wrapDeg: 80,
      },
      16,
      16,
    )
    const corners = [
      field.hits[0],
      field.hits[16],
      field.hits[16 * 17],
      field.hits[16 * 17 + 16],
    ]
    expect(corners.every(Boolean)).toBe(true)
    expect(field.coverage).toBeGreaterThan(0.9)

    const patch = buildProjectedPatch(field, 0.04)
    expect(patch).not.toBeNull()
    const pos = patch!.getAttribute('position')
    let minX = Infinity
    let maxX = -Infinity
    let minY = Infinity
    let maxY = -Infinity
    for (let i = 0; i < pos.count; i++) {
      const x = pos.getX(i)
      const y = pos.getY(i)
      const z = pos.getZ(i)
      minX = Math.min(minX, x)
      maxX = Math.max(maxX, x)
      minY = Math.min(minY, y)
      maxY = Math.max(maxY, y)
      const tube = Math.hypot(Math.hypot(x, y) - 10, z)
      expect(tube).toBeLessThan(3.7)
      expect(Math.hypot(x, y)).toBeGreaterThan(6.6)
    }

    const sizeX = maxX - minX
    const sizeY = maxY - minY
    expect(sizeX).toBeGreaterThan(3.6)
    expect(sizeY).toBeGreaterThan(3.6)
    expect(Math.min(sizeX, sizeY) / Math.max(sizeX, sizeY)).toBeGreaterThan(0.75)

    const midLeft = field.hits[8 * 17]
    const midRight = field.hits[8 * 17 + 16]
    const topW = corners[0]!.point.distanceTo(corners[1]!.point)
    const midW = midLeft!.point.distanceTo(midRight!.point)
    const botW = corners[2]!.point.distanceTo(corners[3]!.point)
    expect(midW / topW).toBeGreaterThan(0.85)
    expect(midW / botW).toBeGreaterThan(0.85)

    const raised = buildStickerDisplay(field, {
      mode: 'raise',
      raiseMm: 1.2,
      recessMm: 0.3,
      shellMm: 0.2,
    })
    expect(raised).not.toBeNull()
    const raisedPos = raised!.getAttribute('position')
    for (let i = 0; i < raisedPos.count; i++) {
      const x = raisedPos.getX(i)
      const y = raisedPos.getY(i)
      const z = raisedPos.getZ(i)
      const tube = Math.hypot(Math.hypot(x, y) - 10, z)
      expect(tube).toBeGreaterThan(3.15)
      expect(tube).toBeLessThan(3.5)
      expect(Math.hypot(x, y)).toBeGreaterThan(6.6)
    }
    geometry.dispose()
    patch!.dispose()
    raised!.dispose()
  })

  it('maps a UV square onto a twisted spiral cylinder', () => {
    const geometry = twistedSpiralCylinder()
    const mesh = new THREE.Mesh(geometry)
    const caster = new THREE.Raycaster(new THREE.Vector3(24, 0, 0), new THREE.Vector3(-1, 0, 0))
    const [hit] = caster.intersectObject(mesh)
    expect(hit?.point && hit.face).toBeTruthy()
    const field = projectStickerField(
      geometry,
      {
        position: [hit.point.x, hit.point.y, hit.point.z],
        normal: [hit.face!.normal.x, hit.face!.normal.y, hit.face!.normal.z],
        rotation: 0,
        width: 5,
        height: 5,
        wrapDeg: 90,
      },
      16,
      16,
    )
    expect(field.coverage).toBeGreaterThan(0.8)
    const corners = [
      field.hits[0],
      field.hits[16],
      field.hits[16 * 17],
      field.hits[16 * 17 + 16],
    ]
    expect(corners.every(Boolean)).toBe(true)

    const patch = buildProjectedPatch(field, 0.02)
    expect(patch).not.toBeNull()
    const bvh = ensureBoundsTree(geometry)
    const closest = { point: new THREE.Vector3(), distance: 0, faceIndex: 0 }
    const pos = patch!.getAttribute('position')
    let minY = Infinity
    let maxY = -Infinity
    let minZ = Infinity
    let maxZ = -Infinity
    for (let i = 0; i < pos.count; i++) {
      const p = new THREE.Vector3(pos.getX(i), pos.getY(i), pos.getZ(i))
      const hit = bvh.closestPointToPoint(p, closest, 0, 1)
      expect(hit).toBeTruthy()
      expect(hit!.distance).toBeLessThan(0.12)
      minY = Math.min(minY, p.y)
      maxY = Math.max(maxY, p.y)
      minZ = Math.min(minZ, p.z)
      maxZ = Math.max(maxZ, p.z)
    }

    const sizeY = maxY - minY
    const sizeZ = maxZ - minZ
    expect(sizeY).toBeGreaterThan(3.2)
    expect(sizeZ).toBeGreaterThan(3.2)
    expect(Math.min(sizeY, sizeZ) / Math.max(sizeY, sizeZ)).toBeGreaterThan(0.65)

    const midLeft = field.hits[8 * 17]
    const midRight = field.hits[8 * 17 + 16]
    const topW = corners[0]!.point.distanceTo(corners[1]!.point)
    const midW = midLeft!.point.distanceTo(midRight!.point)
    const botW = corners[2]!.point.distanceTo(corners[3]!.point)
    expect(midW / topW).toBeGreaterThan(0.7)
    expect(midW / botW).toBeGreaterThan(0.7)
    geometry.dispose()
    patch!.dispose()
  })
})
