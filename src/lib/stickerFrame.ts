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

/** Thinnest and thickest the Thickness slider (colour and raise) goes, mm. */
export const MIN_THICKNESS_MM = 0.1
export const MAX_THICKNESS_MM = 3

/**
 * The value the Thickness slider shows; it sets raiseMm and shellMm together
 * (an inset has its own depth).
 */
export function stickerThicknessMm(sticker: { raiseMm: number }): number {
  return sticker.raiseMm
}

/** The fields to store for a thickness: colour and raise both carry it. */
export function thicknessPatch(mm: number): { raiseMm: number; shellMm: number } {
  return { raiseMm: mm, shellMm: mm }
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
  return wrapRotation(uprightRotation(newNormal, up) + spin)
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
