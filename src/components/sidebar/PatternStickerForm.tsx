import { useEffect, useRef, useState } from 'react'
import type { PatternKind, StickerPattern } from '../../types'
import { DEFAULT_PATTERN, PATTERN_KINDS, PATTERN_TILE_MAX_MM, PATTERN_TILE_MIN_MM } from '../../lib/patterns'
import { loadTile, renderPattern } from '../../lib/patternImage'
import { fileToStickerDataUrl } from '../../lib/stickerImageOps'
import { IMAGE_ACCEPT } from '../appActions'
import { FormActions } from './FormActions'
import { CommitNumber, RotationControl } from './ui'

/** Size (mm) the preview shows, so the repeat size can be judged. */
const PREVIEW_MM = 24

/** A repeating pattern and its colors. Used to add one, and to edit a placed one. */
export function PatternStickerForm({
  initial,
  submitLabel,
  onCancel,
  onSubmit,
  onError,
}: {
  initial?: StickerPattern
  submitLabel: string
  onCancel?: () => void
  onSubmit: (pattern: StickerPattern) => void
  onError: (message: string) => void
}) {
  const [pattern, setPattern] = useState<StickerPattern>(initial ?? DEFAULT_PATTERN)
  const set = (patch: Partial<StickerPattern>) => setPattern((p) => ({ ...p, ...patch }))
  const file = useRef<HTMLInputElement>(null)
  /** The picture that has been read, so the preview draws once it is. */
  const [loaded, setLoaded] = useState<string | null>(null)
  const tile = pattern.tileDataUrl
  useEffect(() => {
    if (!tile) return
    let stale = false
    loadTile(tile)
      .then(() => {
        if (!stale) setLoaded(tile)
      })
      .catch(() => onError('That picture could not be read'))
    return () => {
      stale = true
    }
  }, [tile, onError])
  const isImage = pattern.kind === 'image'
  const preview = !isImage || (tile && loaded === tile) ? renderPattern(pattern, PREVIEW_MM, PREVIEW_MM) : null

  return (
    <div className="text-sticker-panel">
      <label>
        Pattern
        <select
          className="select-input"
          value={pattern.kind}
          onChange={(e) => set({ kind: e.target.value as PatternKind })}
        >
          {PATTERN_KINDS.map((k) => (
            <option key={k.kind} value={k.kind}>
              {k.label}
            </option>
          ))}
        </select>
      </label>
      {isImage && (
        <>
          <input
            ref={file}
            type="file"
            accept={IMAGE_ACCEPT}
            aria-label="Picture to repeat"
            hidden
            onChange={(e) => {
              const picked = e.target.files?.[0]
              e.target.value = ''
              if (!picked) return
              fileToStickerDataUrl(picked)
                .then((tileDataUrl) => set({ tileDataUrl }))
                .catch((err) => onError(err instanceof Error ? err.message : 'That picture could not be read'))
            }}
          />
          <button type="button" className="btn ghost" onClick={() => file.current?.click()}>
            {tile ? 'Change picture…' : 'Choose picture…'}
          </button>
        </>
      )}
      <label className="inline-label">
        Repeat size (mm)
        <CommitNumber
          label="Repeat size (mm)"
          value={pattern.tileMm}
          onCommit={(v) => set({ tileMm: Math.min(PATTERN_TILE_MAX_MM, Math.max(PATTERN_TILE_MIN_MM, v)) })}
        />
      </label>
      <RotationControl label="Turn (°)" deg={pattern.angle} onChange={(angle) => set({ angle })} />
      <div className="row-wrap">
        {!isImage && (
          <label className="inline-label">
            Color
            <input type="color" value={pattern.color} onChange={(e) => set({ color: e.target.value.toUpperCase() })} />
          </label>
        )}
        <button
          type="button"
          className={`chip ${pattern.background ? 'on' : ''}`}
          aria-pressed={!!pattern.background}
          title="Off: the model shows between the marks"
          onClick={() => set({ background: pattern.background ? null : '#FFFFFF' })}
        >
          Background
        </button>
        {pattern.background && (
          <input
            type="color"
            aria-label="Background color"
            value={pattern.background}
            onChange={(e) => set({ background: e.target.value.toUpperCase() })}
          />
        )}
      </div>
      {preview && <img className="drawn-sticker-preview" src={preview} alt="Pattern preview" />}
      <FormActions
        submitLabel={submitLabel}
        disabled={isImage && !tile}
        onCancel={onCancel}
        onSubmit={() => onSubmit(isImage ? pattern : { ...pattern, tileDataUrl: undefined })}
      />
    </div>
  )
}
