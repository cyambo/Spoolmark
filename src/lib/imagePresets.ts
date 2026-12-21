/**
 * Presets for the Edit image dialog: one-tap looks that set the sliders, so a
 * picture can start from a look (Mono, Vivid, Warm…) and be fine-tuned from
 * there. A preset only sets the sliders' values; nothing about it is kept on
 * the sticker, which stores the values as if they had been set by hand.
 *
 * Besides the built-in looks, Save preset keeps the sliders as they are under
 * a name, in this browser (and in settings backups), to use on other stickers.
 */
import type { ImageAdjust } from '../types'
import { ADJUST_FIELDS, normalizeAdjust, stickerAdjust } from './imageAdjust'

export interface ImagePreset {
  id: string
  name: string
  /** Only the sliders that aren't 0; the rest go to 0 when it is picked. */
  adjust: ImageAdjust
}

/**
 * The built-in looks, chosen with the 0.4 mm print in mind: each is a clear
 * change at a sticker's size, not a subtle grade the match would round away.
 */
export const BUILT_IN_PRESETS: readonly ImagePreset[] = [
  { id: 'mono', name: 'Mono', adjust: { saturation: -100 } },
  { id: 'noir', name: 'Noir', adjust: { saturation: -100, contrast: 45, blackPoint: 25, shadows: -20 } },
  { id: 'vivid', name: 'Vivid', adjust: { saturation: 30, vibrance: 40, contrast: 15 } },
  { id: 'warm', name: 'Warm', adjust: { warmth: 40, vibrance: 10 } },
  { id: 'cool', name: 'Cool', adjust: { warmth: -40, vibrance: 10 } },
  { id: 'faded', name: 'Faded', adjust: { fade: 35, contrast: -15, saturation: -20 } },
]

export const IMAGE_PRESETS_KEY = 'spoolmark-image-presets'

/** The longest preset name kept, so a chip stays a chip. */
export const PRESET_NAME_MAX = 40

/** The sliders a preset sets, all of them (0 for the ones it leaves out). */
export function presetValues(preset: ImagePreset): Required<ImageAdjust> {
  return stickerAdjust({ adjust: preset.adjust })
}

/** True when the sliders are exactly where the preset puts them. */
export function matchesPreset(adjust: ImageAdjust, preset: ImagePreset): boolean {
  const a = stickerAdjust({ adjust })
  const p = presetValues(preset)
  return ADJUST_FIELDS.every((f) => a[f.key] === p[f.key])
}

function sanitizeOne(raw: unknown): ImagePreset | null {
  if (!raw || typeof raw !== 'object') return null
  const r = raw as Record<string, unknown>
  const name = typeof r.name === 'string' ? r.name.trim().slice(0, PRESET_NAME_MAX) : ''
  if (!name) return null
  const adjust = normalizeAdjust(r.adjust && typeof r.adjust === 'object' ? (r.adjust as ImageAdjust) : undefined)
  // A preset of all zeros is the same as Reset: nothing worth keeping.
  if (!adjust) return null
  return { id: typeof r.id === 'string' && r.id ? r.id : crypto.randomUUID(), name, adjust }
}

/** Saved presets from storage JSON or a backup; drops entries that can't be used. */
export function sanitizeImagePresets(raw: unknown): ImagePreset[] {
  if (!Array.isArray(raw)) return []
  const out: ImagePreset[] = []
  const ids = new Set<string>()
  for (const entry of raw) {
    const p = sanitizeOne(entry)
    if (!p) continue
    if (ids.has(p.id)) p.id = crypto.randomUUID()
    ids.add(p.id)
    out.push(p)
  }
  return out
}

export function loadImagePresets(storage: Pick<Storage, 'getItem'> = localStorage): ImagePreset[] {
  try {
    return sanitizeImagePresets(JSON.parse(storage.getItem(IMAGE_PRESETS_KEY) ?? '[]'))
  } catch {
    return []
  }
}

export function storeImagePresets(list: ImagePreset[], storage: Pick<Storage, 'setItem' | 'removeItem'> = localStorage) {
  try {
    if (list.length) storage.setItem(IMAGE_PRESETS_KEY, JSON.stringify(list))
    else storage.removeItem(IMAGE_PRESETS_KEY)
  } catch {
    // Storage full or blocked: the preset still works until the page closes.
  }
}

/**
 * Save the sliders under `name`: a new preset, or the one with that name
 * (case insensitive) updated, so saving twice under one name replaces it.
 * Returns the list unchanged when there is no name or every slider is at 0.
 */
export function saveImagePreset(list: ImagePreset[], name: string, adjust: ImageAdjust): ImagePreset[] {
  const trimmed = name.trim().slice(0, PRESET_NAME_MAX)
  const values = normalizeAdjust(adjust)
  if (!trimmed || !values) return list
  const key = trimmed.toLowerCase()
  const i = list.findIndex((p) => p.name.toLowerCase() === key)
  if (i < 0) return [...list, { id: crypto.randomUUID(), name: trimmed, adjust: values }]
  const next = [...list]
  next[i] = { ...list[i]!, name: trimmed, adjust: values }
  return next
}

export function removeImagePreset(list: ImagePreset[], id: string): ImagePreset[] {
  return list.filter((p) => p.id !== id)
}
