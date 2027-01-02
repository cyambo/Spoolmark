import type { ModelPattern } from './lib/modelPattern'
/** How a sticker is put on the model (see Sticker.mapping). */
export type StickerMapping = 'wrap' | 'project'

/**
 * Raise ("On top") = shell standing on the surface (does not cut the base mesh);
 * Inset ("Flush") = shell sunk into the surface, its top flush with the model. Inset never
 * cuts the base mesh here: it is exported as an ordinary part after the base, and
 * PrusaSlicer, Orca and Bambu Studio all let the later (Bambu: smaller) part win
 * where two parts overlap, so the slicer carves the pocket.
 */
/**
 * `raise`: on top of the surface ("On top" in the UI). `inset`: sunk flush
 * into the model ("Flush").
 */
export type StickerMode = 'raise' | 'inset'

/** Where a text sticker's font comes from. */
export type TextFontSource = 'builtin' | 'system' | 'google' | 'upload'

/** A font file saved in the project. */
export interface ProjectFont {
  /** Listed name, unique in the project; a text sticker's `fontName` refers to it. */
  name: string
  /** The font file as a base64 data URL. */
  dataUrl: string
}

/** What a text sticker was drawn from, so its text can be edited and redrawn. */
export interface StickerText {
  text: string
  color: string
  bold: boolean
  fontSource: TextFontSource
  /** Built-in font label, or the family name (installed, Google Fonts or font file). */
  fontName: string
  /** How lines line up with each other. Missing = left. */
  align?: 'center' | 'right'
  /** Extra space between letters, in percent of the font size. Missing = 0. */
  letterSpacing?: number
  /** A line drawn round the letters; `width` is in percent of the font size. */
  outline?: { color: string; width: number }
}

/** QR error correction: how much of the code can be lost and still scan. */
export type QrLevel = 'L' | 'M' | 'Q' | 'H'

/** What a QR code sticker was drawn from, so it can be edited and redrawn. */
export interface StickerQr {
  text: string
  level: QrLevel
  /** The squares. */
  color: string
  /** Behind and around them. */
  background: string
}

export type PatternKind = 'stripes' | 'checker' | 'dots' | 'hexagons' | 'carbon' | 'knurl' | 'wood' | 'image'

/** What a pattern sticker was drawn from: it is redrawn when resized, so the tile keeps its size. */
export interface StickerPattern {
  kind: PatternKind
  /** Size of one repeat (mm). */
  tileMm: number
  /** Turn of the pattern inside the sticker (degrees, counterclockwise). */
  angle: number
  color: string
  /** Between the marks; null leaves the model showing. */
  background: string | null
  /** `image` kind: the picture that repeats, as a data URL. */
  tileDataUrl?: string
}

/**
 * One step of painting, in model coordinates (mm): a round brush dab
 * (`radiusMm`), a fill from the face at `center` (`fillDeg`), or a fill of the
 * side of an edge loop that `center` is on (`loopEdge`). Later steps win.
 */
export interface PaintDab {
  center: [number, number, number]
  radiusMm?: number
  /** Fill: spread from that face, stopping at edges sharper than this (degrees). */
  fillDeg?: number
  /**
   * Loop fill: the ends of one edge of the loop, in the order the face on the
   * side it was picked from runs them.
   */
  loopEdge?: [[number, number, number], [number, number, number]]
  /** Takes paint away instead of adding it. */
  erase?: boolean
}

/** A dab of color painted on the model itself: a filament, or erase. */
export interface ModelDab extends PaintDab {
  /** Filament id; missing only when `erase` is set. */
  filamentId?: string
  /** A pattern over the whole model, in that filament: its marks are painted. */
  pattern?: ModelPattern
}

/**
 * 3MF project target.
 * Orca/Bambu share bbs mixed-filament slots; Snapmaker Orca keeps the same
 * bbs package but lists only the physical filaments and writes the mixes as
 * its own virtual filaments (`mixed_filament_definitions`); Prusa uses solid
 * slots (recipe RGB) + Slic3r_PE_model.config extruders.
 */
export type SlicerTarget = 'orca' | 'bambu' | 'snapmaker' | 'prusa'

/** Every target, in the order the Printer panel lists them. */
export const SLICER_TARGETS: readonly SlicerTarget[] = ['orca', 'bambu', 'snapmaker', 'prusa']

/** Each target's full name, as status lines and the Export window spell it. */
export const SLICER_NAMES: Record<SlicerTarget, string> = {
  orca: 'Orca Slicer',
  bambu: 'Bambu Studio',
  snapmaker: 'Snapmaker Orca',
  prusa: 'PrusaSlicer',
}

export function isSlicerTarget(v: unknown): v is SlicerTarget {
  return typeof v === 'string' && (SLICER_TARGETS as readonly string[]).includes(v)
}

/** Targets that write a bbs (Bambu Studio / Orca family) project. */
export type BbsSlicer = Exclude<SlicerTarget, 'prusa'>

export interface Filament {
  id: string
  name: string
  color: string
  td?: number
  /**
   * TD came from a library (another person's spool), not a TD-1 reading or a
   * value typed for this spool. Cleared when the user edits TD.
   */
  tdApprox?: boolean
  source: 'manual' | 'td1s' | 'filamentcolors'
  /** FilamentColors.xyz swatch id when source is filamentcolors (provenance). */
  libraryId?: number
  /** Canonical FilamentColors swatch URL for attribution / lookup. */
  libraryUrl?: string
  /**
   * Material as typed or as the library lists it ("PLA", "Silk PLA",
   * "PETG-CF"…). The 3MF export maps it to the slicer's filament type.
   * Missing = PLA.
   */
  material?: string
  /** Brand (vendor) as typed or as the library lists it. Missing = Generic. */
  brand?: string
}

/** A printable color made from one filament or a mix of filaments. */
export interface FilamentMix {
  /** Stable key for this mix recipe */
  id: string
  /** Recipe / slicer color (mix of component filament hexes) */
  color: string
  /**
   * How the color looks printed over the object filament at the sticker
   * thickness, using TD (transmission distance). Used for posterize matching.
   */
  apparentColor: string
  /** 0-based indices into the physical filament list + ratios (sum ≈ 1) */
  components: { filamentIndex: number; ratio: number }[]
  isPure: boolean
}

/**
 * Image adjustments, each −100 … 100 (Fade 0 … 100; 0 or missing = unchanged),
 * applied to the image's pixels before its colors are read (see imageAdjust.ts).
 */
export interface ImageAdjust {
  exposure?: number
  brightness?: number
  highlights?: number
  shadows?: number
  contrast?: number
  blackPoint?: number
  saturation?: number
  vibrance?: number
  warmth?: number
  tint?: number
  fade?: number
}

/**
 * Relief: an On top sticker's height follows a grayscale map instead of one
 * flat thickness. White is the full Thickness, black is `baseMm`.
 */
export interface StickerRelief {
  /**
   * Where the heights come from: the sticker's own brightness, or a separate
   * grayscale image (`imageDataUrl`) stretched over the sticker.
   */
  source: 'luminance' | 'image'
  /**
   * `image` source: the height map as a data URL. It follows the sticker's
   * flips, turns and crops, so it stays lined up with the picture.
   */
  imageDataUrl?: string
  /** Dark is high, light is low. Missing = light is high. */
  invert?: boolean
  /** Height (mm) where the map is black. Missing = DEFAULT_RELIEF_BASE_MM. */
  baseMm?: number
}

export interface ColorHeights {
  /**
   * The thickness (mm) colors are still matched at: the sticker's when the
   * first height was set, so raising one color doesn't change the match (and
   * with it the keys the heights are kept under).
   */
  matchMm: number
  /** Height (mm) by the mix key the automatic match picked; 0 = don't print. */
  byColor: Record<string, number>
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
  /**
   * Outward extrusion for raise emboss (mm), also the TD match thickness.
   */
  raiseMm: number
  /** Depth below the surface for inset (mm). Missing = DEFAULT_INSET_MM. */
  insetMm?: number
  /**
   * Raise / inset: bevel width (mm) along the sticker's outline. Raise slopes
   * its top down to the model at the edge; inset narrows its pocket toward the
   * floor. 45° while the width is at most the depth, shallower past that.
   * Missing or 0 = square edges.
   */
  chamferMm?: number
  /**
   * Relief (On top only): the top follows the image's brightness, from
   * `relief.baseMm` (black) up to Thickness (white). Missing = flat.
   */
  relief?: StickerRelief
  /**
   * Level top (color / raise): where part of the sticker lies over stickers
   * below it, build the rest up on a riser in the object filament so the
   * whole top is level instead of stepping up over them. Missing = off.
   */
  levelTop?: boolean
  /**
   * How many mix/palette colors to use (N … 32).
   * Ignored by the full-color GLB export.
   */
  maxColors: number
  /**
   * `wrap`: laid on the surface like vinyl, following the geometry all the way
   * round (laps over itself when longer than the way round). `project`: shot
   * straight along the placement normal. Missing = project (older projects).
   */
  mapping?: StickerMapping
  /**
   * Wrap only: "Don't wrap to back" — stop where the surface turns more than
   * 90° from the placement normal instead of carrying on round the back.
   */
  noWrapBack?: boolean
  /** Project only: max angle between hit normal and projector (degrees). Past this, samples drop. */
  wrapDeg?: number
  /**
   * Printed detail: projection cell size in mm (default 0.4). Each cell is one
   * color sample in the preview and in every export.
   */
  cellMm?: number
  /**
   * Smoothing before the color match, 0 (off) … 4: each cell's median, then
   * this many edge-preserving (bilateral) passes over the cells (see
   * cellColors). Flattens noise and gradients' grain into even areas and
   * keeps thin strokes. Missing = off.
   */
  smoothing?: number
  /**
   * The Edit image dialog's sliders (Exposure, Brightness, Contrast and the
   * rest), applied to the image before Smoothing and the match, in the preview and every export. The stored image itself is
   * never changed. Missing = unadjusted.
   */
  adjust?: ImageAdjust
  /**
   * Remove specks: color islands smaller than this area (mm²) merge into the
   * neighboring color after the match (see mergeSpecks). Missing or 0 = off.
   */
  speckMm2?: number
  /**
   * Color pins. Maps a color the automatic match picked to the
   * color to print it in instead, both as filament-id recipe keys (see
   * `mixKey`). Pins whose filaments are gone are ignored. Missing = all auto.
   */
  colorPins?: Record<string, string>
  /** Single colors that stand lower than `raiseMm`, or don't print. */
  colorHeights?: ColorHeights
  /**
   * Single-color stickers: print every cell in this one filament (by id)
   * instead of the automatic match. Ignored once that filament is removed.
   * Missing = automatic.
   */
  solidFilamentId?: string
  /** Not drawn in the 3D view. Hidden stickers are still exported and still stack. */
  hidden?: boolean
  /** Can't be clicked in the view, moved, edited or deleted until unlocked. */
  locked?: boolean
  /**
   * Copies merged into one group share this id: one row in the sticker list,
   * shared settings, one part per color in the 3MF. Missing = on its own.
   */
  groupId?: string
  /** Text stickers: the text and font they were drawn from. Missing = an image sticker. */
  text?: StickerText
  /** QR code stickers: what the code holds. */
  qr?: StickerQr
  /** Pattern stickers: the repeating pattern. Cleared when the image is edited. */
  pattern?: StickerPattern
  /**
   * The painted area this sticker is limited to: later dabs win. Only the
   * parts of the sticker on the area are printed. Missing = no limit.
   */
  area?: PaintDab[]
  /**
   * Other tools' data for this sticker, by tool name, read from the project
   * file. Spoolmark doesn't use it, but keeps it and writes it back.
   */
  extensions?: Record<string, unknown>
}
