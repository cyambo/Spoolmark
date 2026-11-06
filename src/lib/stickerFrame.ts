import * as THREE from 'three'
import type { StickerMode } from '../types'

/** Build a basis where +Z aligns with the surface normal. */
export function stickerBasis(normal: THREE.Vector3): {
  x: THREE.Vector3
  y: THREE.Vector3
  z: THREE.Vector3
} {
  const z = normal.clone().normalize()
  const up = Math.abs(z.y) < 0.9 ? new THREE.Vector3(0, 1, 0) : new THREE.Vector3(1, 0, 0)
  const x = new THREE.Vector3().crossVectors(up, z).normalize()
  const y = new THREE.Vector3().crossVectors(z, x).normalize()
  return { x, y, z }
}

export function stickerQuaternion(
  normal: [number, number, number],
  rotation: number,
): THREE.Quaternion {
  const n = new THREE.Vector3(...normal)
  const { x, y, z } = stickerBasis(n)
  const m = new THREE.Matrix4().makeBasis(x, y, z)
  const q = new THREE.Quaternion().setFromRotationMatrix(m)
  const spin = new THREE.Quaternion().setFromAxisAngle(z, rotation)
  return q.multiply(spin)
}

/** Coerce legacy recess/combined stickers to raise (emboss shell, no boolean cut). */
export function normalizeStickerMode(mode: string): StickerMode {
  if (mode === 'raise' || mode === 'recess' || mode === 'combined') return 'raise'
  return 'color'
}

/** Printed sticker depth (mm) — also the optical thickness for TD matching. */
export function stickerDepthMm(mode: StickerMode | string, raiseMm: number, shellMm: number) {
  const m = normalizeStickerMode(mode)
  if (m === 'raise') return Math.max(0.05, raiseMm)
  return Math.max(0.05, shellMm)
}

/** TD-matching thickness: raise uses raiseMm, color uses shellMm. */
export function stickerMatchThicknessMm(sticker: {
  mode: StickerMode | string
  raiseMm: number
  shellMm: number
}): number {
  return stickerDepthMm(sticker.mode, sticker.raiseMm, sticker.shellMm)
}

/** Offset along normal so the shell sits mostly outside the surface. */
export function stickerCenterOffset(mode: StickerMode | string, raiseMm: number, shellMm: number) {
  const depth = stickerDepthMm(mode, raiseMm, shellMm)
  return depth / 2 + 0.02
}
