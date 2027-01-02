/**
 * "Report a bug": a link to a new GitHub issue on the bug report form
 * (.github/ISSUE_TEMPLATE/bug_report.yml), with its diagnostics field filled
 * in. Nothing is posted until the user reviews the issue on GitHub and submits it.
 */

export const ISSUES_NEW_URL = 'https://github.com/cyambo/Spoolmark/issues/new'

export interface BugReportInfo {
  version: string
  commit: string
  slicerTarget: string
  /** Layer height and Sub-layers: the layer limit on mixes (not Prusa). */
  layerHeightMm: number
  mixSublayers: boolean
  /** Seconds per filament change for the Export estimate, when the user set their own. */
  changeSeconds?: number | null
  modelKind: string | null
  stickerCount: number
  /** Rotation of the model on the bed (degrees). */
  printSpin?: number
  /** Sticker groups (count only). */
  groupCount?: number
  /** Stickers with Edit image sliders set. */
  adjustedStickerCount?: number
  /** Stickers with Relief on (counts only: no image or model data). */
  reliefStickerCount?: number
  /** Stickers with a color at its own height or skipped. */
  colorHeightStickerCount?: number
  /** QR code and pattern stickers, and stickers limited to a painted area (counts only). */
  qrStickerCount?: number
  patternStickerCount?: number
  paintedStickerCount?: number
  /** Brush dabs and fills of color painted on the model. */
  modelPaintSteps?: number
  /** The kind of pattern over the whole model, when there is one. */
  modelPattern?: string
  /** Font files saved in the project (a count only: no names). */
  projectFontCount?: number
  filamentCount: number
  /** Filaments neither the model nor any sticker prints with. */
  unusedFilamentCount?: number
  userAgent: string
  webSerial: boolean
  /** The tag reader last picked is a Flipper Zero; missing = a PN532 or none. */
  tagReaderFlipper?: boolean
  /** Preferences › Google Fonts; missing = on. */
  googleFonts?: boolean
  /** The page is served through the offline copy (public/sw.js). */
  offlineCopy?: boolean
  /** The desktop app, not a browser; missing = browser. */
  desktop?: boolean
  /** Slicers hidden in Preferences. */
  hiddenSlicers?: readonly string[]
  /** False when the sticker bar's Auto align is off. */
  autoAlign?: boolean
  /** Sidebars the user has hidden. */
  hiddenSidebars?: { left: boolean; right: boolean }
  location: string
}

export function bugReportDiagnostics(info: BugReportInfo): string {
  const lines = [
    `App version: ${info.version}`,
    `App build: ${info.commit}`,
    `Page: ${info.location}`,
    `Browser: ${info.userAgent}`,
    ...(info.desktop ? ['Desktop app: yes'] : []),
    ...(info.offlineCopy ? ['Offline copy: in use'] : []),
    `Web Serial: ${info.webSerial ? 'yes' : 'no'}`,
    ...(info.tagReaderFlipper ? ['Tag reader: Flipper Zero'] : []),
    `Google Fonts: ${info.googleFonts === false ? 'off' : 'on'}`,
    `Slicer target: ${info.slicerTarget}`,
    ...(info.autoAlign === false ? ['Auto align: off'] : []),
    ...(info.hiddenSidebars?.left || info.hiddenSidebars?.right
      ? [`Hidden sidebars: ${(['left', 'right'] as const).filter((s) => info.hiddenSidebars?.[s]).join(', ')}`]
      : []),
    ...(info.hiddenSlicers?.length ? [`Hidden slicers: ${info.hiddenSlicers.join(', ')}`] : []),
    ...(info.slicerTarget !== 'prusa'
      ? [
          info.slicerTarget === 'snapmaker'
            ? `Mix layers: ${info.layerHeightMm} mm`
            : `Mix layers: ${info.layerHeightMm} mm, sub-layers ${info.mixSublayers ? 'on' : 'off'}`,
        ]
      : [`Layer height: ${info.layerHeightMm} mm`]),
    ...(info.changeSeconds != null ? [`Seconds per change: ${info.changeSeconds} (set by user)`] : []),
    `Filaments: ${info.filamentCount}${info.unusedFilamentCount ? `, ${info.unusedFilamentCount} not used` : ''}`,
    `Model: ${info.modelKind ?? 'none loaded'}`,
    ...(info.printSpin ? [`Model rotation: ${info.printSpin}°`] : []),
    `Stickers: ${info.stickerCount}${info.groupCount ? `, ${info.groupCount} group${info.groupCount === 1 ? '' : 's'}` : ''}${info.adjustedStickerCount ? `, ${info.adjustedStickerCount} with image adjustments` : ''}${info.reliefStickerCount ? `, ${info.reliefStickerCount} with relief` : ''}${info.colorHeightStickerCount ? `, ${info.colorHeightStickerCount} with color heights` : ''}`,
    ...(info.qrStickerCount ? [`QR code stickers: ${info.qrStickerCount}`] : []),
    ...(info.patternStickerCount ? [`Pattern stickers: ${info.patternStickerCount}`] : []),
    ...(info.paintedStickerCount ? [`Stickers with a painted area: ${info.paintedStickerCount}`] : []),
    ...(info.modelPaintSteps ? [`Model paint steps: ${info.modelPaintSteps}${info.modelPattern ? `, ${info.modelPattern} pattern` : ''}`] : []),
    ...(info.projectFontCount ? [`Project fonts: ${info.projectFontCount}`] : []),
  ]
  return lines.join('\n')
}

export function bugReportUrl(info: BugReportInfo): string {
  const params = new URLSearchParams({
    template: 'bug_report.yml',
    diagnostics: bugReportDiagnostics(info),
  })
  return `${ISSUES_NEW_URL}?${params.toString()}`
}
