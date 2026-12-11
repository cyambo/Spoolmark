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

/**
 * The model's own "up" in file coordinates. STL is Z-up (the viewer turns it
 * upright); OBJ is Y-up.
 */
export function modelUpAxis(kind: 'stl' | 'obj' | '3mf' | null | undefined): [number, number, number] {
  return kind === 'obj' ? [0, 1, 0] : [0, 0, 1]
}

/**
 * Sticker rotation (radians about the normal) that turns the image's top
 * toward the model's up axis. On faces that point along `up` (tops and
 * bottoms) there is no "up" on the surface, so the default basis is kept.
 */
export function uprightRotation(
  normal: [number, number, number],
  up: [number, number, number],
): number {
  const { x, y, z } = stickerBasis(new THREE.Vector3(...normal))
  const u = new THREE.Vector3(...up).normalize()
  u.addScaledVector(z, -u.dot(z))
  if (u.lengthSq() < 0.1 * 0.1) return 0
  u.normalize()
  // Spinning (x, y) by r about z gives y' = -x·sin r + y·cos r; solve y' = u.
  const r = Math.atan2(-u.dot(x), u.dot(y))
  return Math.abs(r) < 1e-9 ? 0 : r
}

/** Width/height with the longer edge = `size`, keeping the image aspect (w / h). */
export function sizeForAspect(size: number, aspect: number | null | undefined) {
  const a = aspect && Number.isFinite(aspect) && aspect > 0 ? aspect : 1
  return a >= 1 ? { width: size, height: size / a } : { width: size * a, height: size }
}

/** Keep a moved sticker's spin relative to upright when it lands on a new face. */
export function rotationAfterMove(
  sticker: { normal: [number, number, number]; rotation: number },
  newNormal: [number, number, number],
  up: [number, number, number],
): number {
  const spin = sticker.rotation - uprightRotation(sticker.normal, up)
  return uprightRotation(newNormal, up) + spin
}
