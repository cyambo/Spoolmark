import * as THREE from 'three'
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js'
import type { Sticker } from '../types'
import { csgSubtract, csgUnion } from './csg'
import { sampleStickerGrid } from './tdStack'
import { stickerQuaternion } from './stickerFrame'

/** Overshoot so the cutter crosses the surface instead of kissing it. */
export const BOOLEAN_OVERSHOOT = 0.08

export function stickerNeedsBoolean(sticker: Sticker): boolean {
  return sticker.mode === 'raise' || sticker.mode === 'recess' || sticker.mode === 'combined'
}

export function stickerWorldMatrix(sticker: Sticker): THREE.Matrix4 {
  const matrix = new THREE.Matrix4()
  matrix.compose(
    new THREE.Vector3(...sticker.position),
    stickerQuaternion(sticker.normal, sticker.rotation),
    new THREE.Vector3(1, 1, 1),
  )
  return matrix
}

export function buildSilhouetteFromMask(
  cells: { alpha: number }[],
  gridW: number,
  gridH: number,
  width: number,
  height: number,
  zMin: number,
  zMax: number,
): THREE.BufferGeometry | null {
  const depth = Math.abs(zMax - zMin)
  if (depth < 1e-4) return null
  const mid = (zMin + zMax) / 2
  const opaque = cells.filter((cell) => (cell.alpha ?? 0) >= 24).length
  if (opaque === 0) return null
  if (opaque === cells.length) {
    const plate = new THREE.BoxGeometry(width, height, depth)
    plate.translate(0, 0, mid)
    return plate
  }
  const cellW = width / Math.max(1, gridW)
  const cellH = height / Math.max(1, gridH)
  const parts: THREE.BufferGeometry[] = []

  for (let gy = 0; gy < gridH; gy++) {
    for (let gx = 0; gx < gridW; gx++) {
      if ((cells[gy * gridW + gx]?.alpha ?? 0) < 24) continue
      const lx = (gx + 0.5) / gridW - 0.5
      const ly = 0.5 - (gy + 0.5) / gridH
      const box = new THREE.BoxGeometry(cellW * 1.04, cellH * 1.04, depth)
      box.translate(lx * width, ly * height, mid)
      parts.push(box)
    }
  }

  if (parts.length === 0) return null
  const merged = mergeGeometries(parts, false)
  for (const part of parts) part.dispose()
  return merged
}

export async function buildStickerCutter(
  sticker: Sticker,
  zMin: number,
  zMax: number,
): Promise<THREE.BufferGeometry | null> {
  const grid = Math.max(8, Math.min(16, Math.round(Math.max(sticker.width, sticker.height))))
  const gridW = grid
  const gridH = Math.max(8, Math.round(grid * (sticker.height / Math.max(sticker.width, 0.001))))
  const cells = await sampleStickerGrid(sticker.imageDataUrl, gridW, gridH)
  return buildSilhouetteFromMask(cells, gridW, gridH, sticker.width, sticker.height, zMin, zMax)
}

export interface BooleanResult {
  geometry: THREE.BufferGeometry
  operations: number
  error?: string
}

export async function applyStickerBooleans(
  baseGeometry: THREE.BufferGeometry,
  stickers: Sticker[],
): Promise<BooleanResult> {
  const actionable = stickers.filter(stickerNeedsBoolean)
  if (actionable.length === 0) {
    return { geometry: baseGeometry.clone(), operations: 0 }
  }

  let current = baseGeometry.clone()
  let operations = 0
  let error: string | undefined

  for (const sticker of actionable) {
    const matrix = stickerWorldMatrix(sticker)
    try {
      if (sticker.mode === 'recess' || sticker.mode === 'combined') {
        const cutter = await buildStickerCutter(
          sticker,
          -sticker.recessMm,
          BOOLEAN_OVERSHOOT,
        )
        if (cutter) {
          const next = csgSubtract(current, cutter, matrix)
          current.dispose()
          cutter.dispose()
          current = next
          operations += 1
        }
      }
      if (sticker.mode === 'raise' || sticker.mode === 'combined') {
        const cutter = await buildStickerCutter(
          sticker,
          -BOOLEAN_OVERSHOOT,
          sticker.raiseMm,
        )
        if (cutter) {
          const next = csgUnion(current, cutter, matrix)
          current.dispose()
          cutter.dispose()
          current = next
          operations += 1
        }
      }
    } catch (err) {
      error = err instanceof Error ? err.message : 'Boolean operation failed'
    }
  }

  current.computeVertexNormals()
  current.computeBoundingBox()
  return { geometry: current, operations, error }
}
