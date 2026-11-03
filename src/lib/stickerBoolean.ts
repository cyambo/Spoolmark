import * as THREE from 'three'
import type { Sticker } from '../types'
import { csgSubtract, csgUnion } from './csg'
import { sampleStickerGrid } from './tdStack'
import { buildDecalShell } from './stickerDecal'
import { stickerProjectionRes } from './stickerProjection'

/** Overshoot so the cutter crosses the surface instead of kissing it. */
export const BOOLEAN_OVERSHOOT = 0.08

export function stickerNeedsBoolean(sticker: Sticker): boolean {
  return sticker.mode === 'raise' || sticker.mode === 'recess' || sticker.mode === 'combined'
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
    try {
      const { gridW, gridH } = stickerProjectionRes(sticker)
      const mask = await sampleStickerGrid(sticker.imageDataUrl, gridW, gridH)
      const maskGrid = { gridW, gridH }

      if (sticker.mode === 'recess' || sticker.mode === 'combined') {
        const cutter = buildDecalShell(
          baseGeometry,
          sticker,
          -sticker.recessMm,
          BOOLEAN_OVERSHOOT,
          mask,
          maskGrid,
        )
        if (cutter) {
          const next = csgSubtract(current, cutter)
          current.dispose()
          cutter.dispose()
          current = next
          operations += 1
        }
      }
      if (sticker.mode === 'raise' || sticker.mode === 'combined') {
        const cutter = buildDecalShell(
          baseGeometry,
          sticker,
          -BOOLEAN_OVERSHOOT,
          sticker.raiseMm,
          mask,
          maskGrid,
        )
        if (cutter) {
          const next = csgUnion(current, cutter)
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
