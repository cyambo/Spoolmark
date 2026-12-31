import * as THREE from 'three'
import type { StickerMode } from '../types'
import { wrapRotation } from './stickerSize'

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

/** How far an On top (raise) shell sinks into what it sits on, so it fuses (mm). */
export const RAISE_OVERSHOOT_MM = 0.08

/** Default inset depth (mm) when a sticker has none stored. */
export const DEFAULT_INSET_MM = 0.6

/** A mode read from a project file: anything but inset is raise ("On top"). */
export function normalizeStickerMode(mode: unknown): StickerMode {
  return mode === 'inset' ? 'inset' : 'raise'
}

/** Inset depth (mm), defaulted and clamped like the other depths. */
export function stickerInsetMm(sticker: { insetMm?: number }): number {
  const d = sticker.insetMm
  return Math.max(0.05, typeof d === 'number' && Number.isFinite(d) ? d : DEFAULT_INSET_MM)
}

/** Printed sticker depth (mm) — also the optical thickness for TD matching. */
export function stickerDepthMm(mode: StickerMode, raiseMm: number, insetMm: number = DEFAULT_INSET_MM) {
  return Math.max(0.05, mode === 'inset' ? insetMm : raiseMm)
}

/** Thinnest and thickest the Thickness slider (color and raise) goes, mm. */
export const MIN_THICKNESS_MM = 0.1
export const MAX_THICKNESS_MM = 3

/** The value the Thickness slider shows (an inset has its own depth). */
export function stickerThicknessMm(sticker: { raiseMm: number }): number {
  return sticker.raiseMm
}

/** The fields to store for a thickness. */
export function thicknessPatch(mm: number): { raiseMm: number } {
  return { raiseMm: mm }
}

/** TD-matching thickness: raise uses raiseMm, inset insetMm. */
export function stickerMatchThicknessMm(sticker: {
  mode: StickerMode
  raiseMm: number
  insetMm?: number
}): number {
  return stickerDepthMm(sticker.mode, sticker.raiseMm, stickerInsetMm(sticker))
}

/** Inset stickers sit in the model: they never lift over, or lift, other stickers. */
export function isInsetSticker(sticker: { mode: StickerMode }): boolean {
  return sticker.mode === 'inset'
}

/**
 * The model's own "up" in file coordinates. STL and 3MF are Z-up (the viewer
 * turns them upright); OBJ is Y-up.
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

/**
 * The direction the image's top points (unit, across the surface), for a
 * sticker's normal and rotation. uprightRotation(normal, up) turns it back
 * into the rotation. The project file stores this instead of the rotation.
 */
export function stickerUpVector(normal: [number, number, number], rotation: number): [number, number, number] {
  const { y, z } = stickerBasis(new THREE.Vector3(...normal))
  if (rotation) y.applyQuaternion(new THREE.Quaternion().setFromAxisAngle(z, rotation))
  return [y.x, y.y, y.z]
}

/** Width/height with the longer edge = `size`, keeping the image aspect (w / h). */
export function sizeForAspect(size: number, aspect: number | null | undefined) {
  const a = aspect && Number.isFinite(aspect) && aspect > 0 ? aspect : 1
  return a >= 1 ? { width: size, height: size / a } : { width: size * a, height: size }
}

/** Faces within 45° of vertical are walls (|cosine| to up, with room for rounding). */
const WALL_DOT = Math.SQRT1_2 + 1e-4

/**
 * The rotation auto align gives a sticker with no spin of its own. Walls stand
 * it upright. On tops, slopes and undersides "upright" would mean uphill, which
 * swings right round as a sticker crosses a rounded top, so they take the flat
 * face's direction instead, tilted to lie on the surface.
 */
export function alignedRotation(
  normal: [number, number, number],
  up: [number, number, number],
): number {
  const n = new THREE.Vector3(...normal).normalize()
  const u = new THREE.Vector3(...up).normalize()
  const dot = n.dot(u)
  if (Math.abs(dot) <= WALL_DOT) return uprightRotation(normal, up)
  const flat = u.multiplyScalar(Math.sign(dot))
  const tilt = new THREE.Quaternion().setFromUnitVectors(flat, n)
  const top = new THREE.Vector3(...stickerUpVector([flat.x, flat.y, flat.z], 0)).applyQuaternion(tilt)
  return uprightRotation(normal, [top.x, top.y, top.z])
}

/**
 * A moved sticker's rotation on its new face. With auto align, it keeps its
 * spin relative to the aligned direction. Without, the image only turns as far
 * as the surface does between the two places.
 */
export function rotationAfterMove(
  sticker: { normal: [number, number, number]; rotation: number },
  newNormal: [number, number, number],
  up: [number, number, number],
  autoAlign = true,
): number {
  if (!autoAlign) {
    const turn = new THREE.Quaternion().setFromUnitVectors(
      new THREE.Vector3(...sticker.normal).normalize(),
      new THREE.Vector3(...newNormal).normalize(),
    )
    const top = new THREE.Vector3(...stickerUpVector(sticker.normal, sticker.rotation)).applyQuaternion(turn)
    return wrapRotation(uprightRotation(newNormal, [top.x, top.y, top.z]))
  }
  const spin = sticker.rotation - alignedRotation(sticker.normal, up)
  return wrapRotation(alignedRotation(newNormal, up) + spin)
}

/**
 * Name for a new sticker: one past the highest "Sticker N" in use, so a
 * delete never leads to two stickers with the same name.
 */
export function nextStickerName(existing: readonly string[]): string {
  let max = 0
  for (const name of existing) {
    const m = /^Sticker (\d+)$/.exec(name)
    if (m) max = Math.max(max, Number(m[1]))
  }
  return `Sticker ${Math.max(max, existing.length) + 1}`
}

/** "Logo copy", then "Logo copy 2", "Logo copy 3"… whichever is free. */
export function copyStickerName(name: string, existing: readonly string[]): string {
  const taken = new Set(existing)
  const base = `${name.replace(/ copy(?: \d+)?$/, '')} copy`
  if (!taken.has(base)) return base
  for (let i = 2; ; i++) if (!taken.has(`${base} ${i}`)) return `${base} ${i}`
}
