export type StickerMode = 'color' | 'raise' | 'recess' | 'combined'
export type ColorMatchMode = 'nearest' | 'stack'
export type LightingMode = 'front' | 'back'

export interface Filament {
  id: string
  name: string
  color: string
  td?: number
  brand?: string
  material?: string
  source: 'manual' | 'td1s'
  createdAt: string
  updatedAt: string
}

export interface Sticker {
  id: string
  name: string
  imageDataUrl: string
  /** Local-space hit point on the model */
  position: [number, number, number]
  /** Local-space surface normal */
  normal: [number, number, number]
  /** Extra spin around the surface normal (radians) */
  rotation: number
  width: number
  height: number
  mode: StickerMode
  /** Outward extrusion for raise / combined (mm) */
  raiseMm: number
  /** Inward extrusion for recess / combined (mm) */
  recessMm: number
  /** Thin shell thickness for color-only (mm) */
  shellMm: number
  /** Max distinct filaments used when quantizing this sticker */
  maxColors: number
  /** v1 nearest solid vs v2 TD layer stacking */
  matchMode: ColorMatchMode
  layerHeightMm: number
  maxLayers: number
  lighting: LightingMode
  /** Max angle (deg) between the projector and the surface normal */
  wrapDeg: number
  /** Projection grid resolution along the sticker width */
  projectRes: number
}

export interface AppState {
  modelUrl: string | null
  modelName: string | null
  filaments: Filament[]
  stickers: Sticker[]
  selectedStickerId: string | null
  placeMode: boolean
  pendingImage: string | null
  baseFilamentId: string | null
}
