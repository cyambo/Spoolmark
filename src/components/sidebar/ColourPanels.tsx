import { MAX_THICKNESS_MM } from '../../lib/stickerFrame'
import { CommitNumber } from './ui'
import { colorSkipped } from '../../lib/colorHeights'
import { stickerHasRelief } from '../../lib/stickerRelief'
import { useMemo, useState } from 'react'
import { mixPercents } from '../../lib/mixPercent'
import * as THREE from 'three'
import type { AppStore } from '../../hooks/useAppStore'
import { usePosterizedImage } from '../../hooks/usePosterizedImage'
import type { StickerCheck } from '../../hooks/useStickerCheck'
import { buildFilamentMixPalette } from '../../lib/color'
import { mixKey } from '../../lib/colorPins'
import {
  printCheckExtent,
  printCheckIssues,
  FLAG_COLORS,
  FLAG_FOLD,
  FLAG_STEEP_MIX,
  FLAG_GAP,
  FLAG_SPECK,
  FLAG_THIN,
  FLAG_THIN_COLOR,
  FLAG_THIN_WALL,
  hasPrintIssues,
  printCheckPixels,
} from '../../lib/printCheck'
import type { Filament, FilamentMix } from '../../types'
import { isWebSerialSupported } from '../../lib/td1s'
import { FilamentLibraryPicker } from '../FilamentLibraryPicker'
import { MyFilamentsPicker } from './MyFilaments'
import type { MyFilament } from '../../lib/myFilaments'
import { MAX_FILAMENTS } from '../../lib/limits'
import type { MixPrintSettings } from '../../lib/mixLayers'

export function PosterizePreview({
  imageDataUrl,
  filaments,
  maxColors,
  objectFilament,
  thicknessMm,
  stickers,
  stickerId,
  geometry,
  print,
}: {
  imageDataUrl: string
  filaments: AppStore['filaments']
  maxColors: number
  objectFilament: AppStore['filaments'][number] | null
  thicknessMm: number
  stickers: AppStore['stickers']
  stickerId: string
  geometry: THREE.BufferGeometry | null
  /** Layer limit on mixes (Orca, Bambu); null = none. */
  print: MixPrintSettings | null
}) {
  const poster = usePosterizedImage(
    imageDataUrl,
    filaments,
    maxColors,
    true,
    objectFilament,
    thicknessMm,
    { stickers, stickerId, baseGeometry: geometry, print },
  )

  return (
    <div className="posterize-preview">
      <div className="posterize-pair">
        <figure>
          <img src={imageDataUrl} alt="Original" />
          <figcaption>Original</figcaption>
        </figure>
        <figure>
          <img src={poster} alt="Posterized" />
          <figcaption>As printed</figcaption>
        </figure>
      </div>
    </div>
  )
}

/** Data URL of the print-check image (one pixel per cell, scaled up in CSS). */
function useCheckImage(result: StickerCheck | null): string | null {
  return useMemo(() => {
    if (!result || !hasPrintIssues(result.check)) return null
    const { gridW, gridH, cellRgb, check } = result
    const canvas = document.createElement('canvas')
    canvas.width = gridW
    canvas.height = gridH
    const ctx = canvas.getContext('2d')
    if (!ctx) return null
    const pixels = printCheckPixels(check, gridW, gridH, (i) => {
      const rgb = cellRgb[i]!
      return rgb < 0 ? null : [rgb >> 16, (rgb >> 8) & 255, rgb & 255]
    })
    ctx.putImageData(new ImageData(pixels, gridW, gridH), 0, 0)
    return canvas.toDataURL('image/png')
  }, [result])
}

const CHECK_LEGEND: { flag: number; label: string }[] = [
  { flag: FLAG_THIN_WALL, label: 'wall too thin' },
  { flag: FLAG_THIN, label: 'thin detail' },
  { flag: FLAG_GAP, label: 'gap closes' },
  { flag: FLAG_THIN_COLOR, label: 'thin color' },
  { flag: FLAG_SPECK, label: 'speck' },
  { flag: FLAG_FOLD, label: 'smoothed over groove or ridge' },
  { flag: FLAG_STEEP_MIX, label: 'mix on steep face (stripes)' },
]

function rgbCss(flag: number): string {
  const [r, g, b] = FLAG_COLORS[flag]!
  return `rgb(${r} ${g} ${b})`
}

/** Printability warnings for the selected sticker, with a marked-up image. */
export function PrintCheckPanel({
  result,
  nozzleMm,
  collapsed = false,
}: {
  result: StickerCheck | null
  nozzleMm: number
  /** Start as one line with the number of issues. */
  collapsed?: boolean
}) {
  const image = useCheckImage(result)
  if (!result) {
    return <p className="hint">Print check: working…</p>
  }
  const issues = printCheckIssues(result.check)
  if (!issues.length) {
    return <p className="hint print-ok">Print check: fine for a {nozzleMm} mm nozzle.</p>
  }
  const flagsUsed = new Set(result.check.flags)
  const extent = printCheckExtent(result.check)
  return (
    <details className="print-check" role="status" open={!collapsed}>
      <summary className="print-check-title">
        Print check: {issues.length} {issues.length === 1 ? 'issue' : 'issues'} · {nozzleMm} mm nozzle
      </summary>
      {extent && <p className="hint">{extent}</p>}
      <ul>
        {issues.map((issue) => (
          <li key={issue.summary}>
            <details>
              <summary>{issue.summary}</summary>
              <p>{issue.detail}</p>
            </details>
          </li>
        ))}
      </ul>
      {image && (
        <img
          className="print-check-image"
          src={image}
          alt="Sticker cells, with the ones that won't print well marked"
          style={{ aspectRatio: `${result.gridW} / ${result.gridH}` }}
        />
      )}
      <div className="print-check-legend">
        {CHECK_LEGEND.filter((l) => flagsUsed.has(l.flag)).map((l) => (
          <span key={l.flag}>
            <i style={{ background: rgbCss(l.flag) }} />
            {l.label}
          </span>
        ))}
      </div>
      <details className="print-check-fixes">
        <summary>How to fix</summary>
        <p className="hint">
          Make the sticker larger, use fewer Mix colors, raise Remove specks or Smoothing, a larger
          Detail (Color window › More), or pin small colors into a neighbor in Colors.
        </p>
      </details>
    </details>
  )
}

function mixLabel(mix: FilamentMix, filaments: AppStore['filaments']): string {
  if (mix.isPure) return filaments[mix.components[0]!.filamentIndex]?.name ?? 'Filament'
  const percents = mixPercents(mix.components.map((c) => c.ratio))
  return mix.components
    .map((c, i) => `${filaments[c.filamentIndex]?.name ?? '?'} ${percents[i]}%`)
    .join(' + ')
}

/**
 * The colors the match chose for this sticker, and a "prints
 * as" choice for each — automatic, another color it uses (merge), or any
 * single filament.
 */
export function ColorPinsPanel({
  result,
  sticker,
  filaments,
  onPin,
  onClear,
  onHeight,
}: {
  result: StickerCheck | null
  sticker: AppStore['stickers'][number]
  filaments: AppStore['filaments']
  onPin: (from: string, to: string | null) => void
  onClear: () => void
  /** mm, 0 to skip the color, null for the sticker's Thickness. */
  onHeight: (key: string, mm: number | null, otherKeys: readonly string[]) => void
}) {
  if (!result || !result.colors.length) return null
  // A filament picked for the whole sticker overrides pins (Sticker color panel).
  if (sticker.solidFilamentId && filaments.some((f) => f.id === sticker.solidFilamentId)) return null
  const total = result.colors.reduce((s, c) => s + c.cells, 0) || 1
  const pinned = Object.keys(sticker.colorPins ?? {}).length
  // Targets: every color the sticker uses (to merge), then each filament.
  const targets = new Map<string, string>()
  for (const c of result.colors) targets.set(c.key, mixLabel(c.mix, filaments))
  const pures = buildFilamentMixPalette(filaments, filaments.length).filter((m) => m.isPure)
  for (const m of pures) {
    const key = mixKey(m, filaments)
    if (key && !targets.has(key)) targets.set(key, mixLabel(m, filaments))
  }
  // Flush stickers stay flat and Relief sets its own heights: only Skip there.
  const heights = sticker.mode !== 'inset' && !stickerHasRelief(sticker)
  const keys = result.colors.map((c) => c.key)
  return (
    <div className="color-pins">
      <p className="print-check-title">
        Colors ({result.colors.length})
        {pinned > 0 && (
          <button type="button" className="btn ghost icon" onClick={onClear}>
            Reset {pinned} pin{pinned === 1 ? '' : 's'}
          </button>
        )}
      </p>
      {!heights && <p className="meta">Color heights need an On top sticker without Relief.</p>}
      <ul>
        {result.colors.map((c) => {
          const pinTo = sticker.colorPins?.[c.key]
          const skipped = colorSkipped(sticker, c.key)
          const name = mixLabel(c.mix, filaments)
          return (
            <li key={c.key}>
              <span
                className="swatch static"
                style={{ background: c.apparentHex }}
                title={c.apparentHex}
              />
              <span className="color-pin-name">
                {mixLabel(c.mix, filaments)}
                <span className="meta"> · {Math.max(1, Math.round((100 * c.cells) / total))}%</span>
              </span>
              <select
                className="select-input"
                aria-label={`Print ${mixLabel(c.mix, filaments)} as`}
                value={pinTo && targets.has(pinTo) ? pinTo : ''}
                onChange={(e) => onPin(c.key, e.target.value || null)}
              >
                <option value="">Auto</option>
                {[...targets].map(([key, label]) =>
                  key === c.key ? null : (
                    <option key={key} value={key}>
                      → {label}
                    </option>
                  ),
                )}
              </select>
              {pinTo && (
                <span
                  className="swatch static"
                  style={{ background: c.printsAs.apparentHex }}
                  title={`Prints as ${c.printsAs.apparentHex}`}
                />
              )}
              <span className="color-height">
                {heights && !skipped && (
                  <label>
                    Height (mm)
                    <CommitNumber
                      label={`Height of ${name} (mm)`}
                      value={Math.min(sticker.raiseMm, sticker.colorHeights?.byColor[c.key] ?? sticker.raiseMm)}
                      onCommit={(mm) => onHeight(c.key, Math.min(MAX_THICKNESS_MM, mm), keys)}
                    />
                  </label>
                )}
                <button
                  type="button"
                  className={`chip ${skipped ? 'on' : ''}`}
                  aria-pressed={skipped}
                  aria-label={`Skip ${name}`}
                  title="Don't print this color: the model shows there"
                  onClick={() => onHeight(c.key, skipped ? null : 0, keys)}
                >
                  Skip
                </button>
              </span>
            </li>
          )
        })}
      </ul>
      <p className="hint">
        Pick what a color prints as: merge near-duplicates into one, or force a filament the match
        didn&apos;t pick. Applies to the preview and the 3MF.
      </p>
    </div>
  )
}

/**
 * Single-color stickers: Change color… prints the whole sticker in one
 * filament, picked from the list, My filaments, the FilamentColors library
 * or a TD-1 scan.
 */
export function StickerColorPanel({
  result,
  sticker,
  filaments,
  baseFilamentId,
  scanning,
  onPick,
  onScan,
  onCancelScan,
  tagScanning = false,
  onScanTag,
  onCancelTagScan,
  onAddLibrary,
  myFilaments,
  onUseMyFilament,
  onHelp,
  onStatus,
}: {
  result: StickerCheck | null
  sticker: AppStore['stickers'][number]
  filaments: AppStore['filaments']
  baseFilamentId: string | null
  scanning: boolean
  onPick: (filamentId: string | null) => void
  /** Scan a spool with the TD-1S. */
  onScan: () => void
  onCancelScan: () => void
  tagScanning?: boolean
  /** Scan a spool's NFC tag. */
  onScanTag: () => void
  onCancelTagScan?: () => void
  onAddLibrary: (filament: Omit<Filament, 'id'>) => void
  myFilaments: readonly MyFilament[]
  onUseMyFilament: (entry: MyFilament) => void
  onHelp: () => void
  onStatus: (message: string) => void
}) {
  const [open, setOpen] = useState(false)
  const solid = filaments.find((f) => f.id === sticker.solidFilamentId) ?? null
  const single = !!solid || result?.colors.length === 1
  if (!single) return null
  const autoColor = result?.colors[0]
  const currentName = solid ? solid.name : autoColor ? mixLabel(autoColor.mix, filaments) : '…'
  const currentHex = solid ? solid.color : (autoColor?.printsAs.apparentHex ?? 'transparent')
  const full = filaments.length >= MAX_FILAMENTS
  return (
    <div className="color-pins sticker-color">
      <p className="print-check-title">
        <span>
          <span className="swatch static mini" style={{ background: currentHex }} aria-hidden />
          Sticker color: {currentName}
          {!solid && <span className="meta"> (auto)</span>}
        </span>
        <button
          type="button"
          className="btn ghost icon"
          aria-expanded={open}
          onClick={() => setOpen((v) => !v)}
        >
          {open ? 'Done' : 'Change color…'}
        </button>
      </p>
      {open && (
        <>
          <div className="sticker-color-chips" role="group" aria-label="Print the sticker in">
            {filaments.map((f) => {
              const isBase = f.id === baseFilamentId
              return (
                <button
                  key={f.id}
                  type="button"
                  className={`chip ${solid?.id === f.id ? 'on' : ''}`}
                  aria-pressed={solid?.id === f.id}
                  disabled={isBase}
                  title={
                    isBase
                      ? "The model's own filament: the sticker would print nothing"
                      : `Print the whole sticker in ${f.name}`
                  }
                  onClick={() => {
                    onPick(f.id)
                    onStatus(`${sticker.name} prints in ${f.name}`)
                  }}
                >
                  <span className="swatch static mini" style={{ background: f.color }} aria-hidden />
                  {f.name}
                </button>
              )
            })}
          </div>
          <div className="mode-row">
            {scanning ? (
              <button type="button" className="btn ghost" onClick={onCancelScan}>
                Cancel scan
              </button>
            ) : (
              <button
                type="button"
                className="btn secondary"
                onClick={onScan}
                disabled={full || !isWebSerialSupported() || tagScanning}
                title={
                  !isWebSerialSupported()
                    ? 'Web Serial needs Chrome or Edge on desktop'
                    : full
                      ? `Maximum ${MAX_FILAMENTS} filaments`
                      : 'Scan a spool and print the sticker in it'
                }
              >
                Scan with TD-1 (USB)
              </button>
            )}
            {tagScanning ? (
              <button type="button" className="btn ghost" onClick={onCancelTagScan}>
                Cancel scan
              </button>
            ) : (
              <button
                type="button"
                className="btn secondary"
                onClick={onScanTag}
                disabled={full || !isWebSerialSupported() || scanning}
                title={
                  !isWebSerialSupported()
                    ? 'Web Serial needs Chrome or Edge on desktop'
                    : full
                      ? `Maximum ${MAX_FILAMENTS} filaments`
                      : 'Read a spool’s NFC tag and print the sticker in it'
                }
              >
                Scan tag (USB)
              </button>
            )}
            {solid && (
              <button
                type="button"
                className="btn ghost"
                onClick={() => {
                  onPick(null)
                  onStatus(`${sticker.name} back to the automatic color`)
                }}
              >
                Back to auto
              </button>
            )}
          </div>
          <MyFilamentsPicker
            entries={myFilaments}
            loaded={filaments}
            addLabel="Use"
            disabled={scanning || tagScanning}
            onAdd={onUseMyFilament}
            onHelp={onHelp}
          />
          <FilamentLibraryPicker
            disabled={scanning || tagScanning}
            addedIds={[]}
            addLabel="Use"
            onAdd={onAddLibrary}
            onStatus={onStatus}
          />
          <p className="hint">
            Pick a filament to print the whole sticker in, scan a spool with the TD-1, scan its tag, or
            use one from My filaments or the FilamentColors library (these are added to Filaments).
          </p>
        </>
      )}
    </div>
  )
}
