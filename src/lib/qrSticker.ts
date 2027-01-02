/** QR code stickers: the squares, how big they print, and the picture. */
import qrcode from 'qrcode-generator'
import type { QrLevel, StickerQr } from '../types'
import { CELL_MM_MIN } from './limits'
import { defaultCellMm } from './stickerProjection'

export const QR_LEVELS: { level: QrLevel; label: string }[] = [
  { level: 'L', label: 'Low (7%)' },
  { level: 'M', label: 'Medium (15%)' },
  { level: 'Q', label: 'High (25%)' },
  { level: 'H', label: 'Highest (30%)' },
]

export const DEFAULT_QR: Omit<StickerQr, 'text'> = { level: 'M', color: '#000000', background: '#FFFFFF' }

/** Blank squares round the code, which scanners need to find it. */
export const QR_QUIET = 4

/** Picture pixels per square. */
const QR_PIXELS = 12

/**
 * The code's squares, without the blank margin: true = dark. Throws when the
 * text is too long for a QR code.
 */
export function qrMatrix(text: string, level: QrLevel): boolean[][] {
  // Byte mode as UTF-8, which phones read; the library's own default is Latin-1.
  qrcode.stringToBytes = (s: string) => Array.from(new TextEncoder().encode(s))
  const code = qrcode(0, level)
  code.addData(text, 'Byte')
  try {
    code.make()
  } catch {
    throw new Error('That is too long for a QR code')
  }
  const n = code.getModuleCount()
  return Array.from({ length: n }, (_, y) => Array.from({ length: n }, (_, x) => code.isDark(y, x)))
}

/** Squares along one side, margin included. */
export function qrSide(qr: Pick<StickerQr, 'text' | 'level'>): number {
  return qrMatrix(qr.text, qr.level).length + QR_QUIET * 2
}

/** Side of one printed square (mm) on a sticker of this size. */
export function qrModuleMm(qr: Pick<StickerQr, 'text' | 'level'>, widthMm: number, heightMm: number): number {
  return Math.min(widthMm, heightMm) / qrSide(qr)
}

/** Smallest square a nozzle prints cleanly: two lines wide. */
export function qrMinModuleMm(nozzleMm: number): number {
  return nozzleMm * 2
}

/** The printed detail (mm) for squares this big: four cells across each, and no coarser than usual. */
export function qrCellMm(moduleMm: number, nozzleMm: number): number {
  return Math.max(CELL_MM_MIN, Math.min(defaultCellMm(nozzleMm), moduleMm / 4))
}

/** A warning when the squares are too small to print, or null. */
export function qrModuleWarning(
  qr: Pick<StickerQr, 'text' | 'level'>,
  widthMm: number,
  heightMm: number,
  nozzleMm: number,
): { summary: string; detail: string } | null {
  const module = qrModuleMm(qr, widthMm, heightMm)
  const min = qrMinModuleMm(nozzleMm)
  if (module >= min - 1e-6) return null
  const need = Math.ceil(min * qrSide(qr) * 10) / 10
  return {
    summary: 'QR squares too small',
    detail: `The code's squares are ${module.toFixed(2)} mm, under two ${nozzleMm} mm lines, so it may not scan. Make the sticker at least ${need} × ${need} mm, shorten the text, or lower Error correction.`,
  }
}

/** The code as a PNG data URL, one flat color per square. */
export function renderQr(qr: StickerQr): string {
  const matrix = qrMatrix(qr.text, qr.level)
  const side = (matrix.length + QR_QUIET * 2) * QR_PIXELS
  const canvas = document.createElement('canvas')
  canvas.width = canvas.height = side
  const ctx = canvas.getContext('2d')
  if (!ctx) throw new Error('Canvas unavailable')
  ctx.fillStyle = qr.background
  ctx.fillRect(0, 0, side, side)
  ctx.fillStyle = qr.color
  matrix.forEach((row, y) =>
    row.forEach((dark, x) => {
      if (dark) ctx.fillRect((x + QR_QUIET) * QR_PIXELS, (y + QR_QUIET) * QR_PIXELS, QR_PIXELS, QR_PIXELS)
    }),
  )
  return canvas.toDataURL('image/png')
}
