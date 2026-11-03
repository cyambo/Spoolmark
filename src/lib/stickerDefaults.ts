import type { Sticker } from '../types'
import { loadImage } from './color'

export const STICKER_PREFS_KEY = 'stick-stl-sticker-prefs'

export interface StickerPrefs {
  matchMode: Sticker['matchMode']
  layerHeightMm: number
  maxLayers: number
  lighting: Sticker['lighting']
  mode: Sticker['mode']
  wrapDeg: number
  projectRes: number
}

export const DEFAULT_STICKER_PREFS: StickerPrefs = {
  matchMode: 'stack',
  layerHeightMm: 0.08,
  maxLayers: 8,
  lighting: 'front',
  mode: 'color',
  wrapDeg: 80,
  projectRes: 28,
}

export function loadStickerPrefs(): StickerPrefs {
  try {
    const raw = localStorage.getItem(STICKER_PREFS_KEY)
    if (!raw) return { ...DEFAULT_STICKER_PREFS }
    const parsed = JSON.parse(raw) as Partial<StickerPrefs>
    return {
      ...DEFAULT_STICKER_PREFS,
      ...parsed,
      matchMode: parsed.matchMode === 'nearest' ? 'nearest' : 'stack',
      lighting: parsed.lighting === 'back' ? 'back' : 'front',
      mode:
        parsed.mode === 'raise' || parsed.mode === 'recess' || parsed.mode === 'combined'
          ? parsed.mode
          : 'color',
      wrapDeg:
        typeof parsed.wrapDeg === 'number' && Number.isFinite(parsed.wrapDeg)
          ? parsed.wrapDeg
          : DEFAULT_STICKER_PREFS.wrapDeg,
      projectRes:
        typeof parsed.projectRes === 'number' && Number.isFinite(parsed.projectRes)
          ? parsed.projectRes
          : DEFAULT_STICKER_PREFS.projectRes,
    }
  } catch {
    return { ...DEFAULT_STICKER_PREFS }
  }
}

export function saveStickerPrefs(prefs: StickerPrefs): void {
  localStorage.setItem(STICKER_PREFS_KEY, JSON.stringify(prefs))
}

export function normalizeSticker(sticker: Sticker): Sticker {
  return {
    ...sticker,
    matchMode: sticker.matchMode ?? 'stack',
    layerHeightMm: sticker.layerHeightMm ?? 0.08,
    maxLayers: sticker.maxLayers ?? 8,
    lighting: sticker.lighting ?? 'front',
    maxColors: sticker.maxColors ?? 4,
    shellMm: sticker.shellMm ?? 0.2,
    raiseMm: sticker.raiseMm ?? 0.4,
    recessMm: sticker.recessMm ?? 0.3,
    wrapDeg: sticker.wrapDeg ?? 80,
    projectRes: sticker.projectRes ?? 20,
  }
}

export async function measureStickerSize(imageDataUrl: string, maxEdge = 18) {
  const img = await loadImage(imageDataUrl)
  const aspect = img.naturalWidth / Math.max(1, img.naturalHeight)
  if (aspect >= 1) {
    return { width: maxEdge, height: maxEdge / aspect, aspect }
  }
  return { width: maxEdge * aspect, height: maxEdge, aspect }
}
