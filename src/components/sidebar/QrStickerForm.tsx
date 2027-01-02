import { useMemo, useState } from 'react'
import type { QrLevel, StickerQr } from '../../types'
import { DEFAULT_QR, QR_LEVELS, renderQr } from '../../lib/qrSticker'
import { FormActions } from './FormActions'

/** Rough lightness of a hex color, 0 … 1: scanners need dark squares on light. */
function lightness(hex: string): number {
  const [r, g, b] = [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16) / 255)
  return 0.2126 * r! + 0.7152 * g! + 0.0722 * b!
}

/** What a QR code holds and how it looks. Used to add one, and to edit a placed one. */
export function QrStickerForm({
  initial,
  submitLabel,
  onCancel,
  onSubmit,
}: {
  initial?: StickerQr
  submitLabel: string
  onCancel?: () => void
  onSubmit: (qr: StickerQr) => void
}) {
  const [text, setText] = useState(initial?.text ?? '')
  const [level, setLevel] = useState<QrLevel>(initial?.level ?? DEFAULT_QR.level)
  const [color, setColor] = useState(initial?.color ?? DEFAULT_QR.color)
  const [background, setBackground] = useState(initial?.background ?? DEFAULT_QR.background)
  const preview = useMemo(() => {
    if (!text) return { url: null, error: null }
    try {
      return { url: renderQr({ text, level, color, background }), error: null }
    } catch (err) {
      return { url: null, error: err instanceof Error ? err.message : 'QR code failed' }
    }
  }, [text, level, color, background])

  return (
    <div className="text-sticker-panel">
      <label>
        Link or text
        <textarea rows={2} value={text} placeholder="https://…" onChange={(e) => setText(e.target.value)} />
      </label>
      <label>
        Error correction
        <select className="select-input" value={level} onChange={(e) => setLevel(e.target.value as QrLevel)}>
          {QR_LEVELS.map((l) => (
            <option key={l.level} value={l.level}>
              {l.label}
            </option>
          ))}
        </select>
      </label>
      <div className="row-wrap">
        <label className="inline-label">
          Squares
          <input type="color" value={color} onChange={(e) => setColor(e.target.value.toUpperCase())} />
        </label>
        <label className="inline-label">
          Background
          <input type="color" value={background} onChange={(e) => setBackground(e.target.value.toUpperCase())} />
        </label>
      </div>
      {lightness(background) - lightness(color) < 0.4 && (
        <p className="hint warn">Scanners need dark squares on a much lighter background.</p>
      )}
      {preview.error && <p className="hint warn">{preview.error}</p>}
      {preview.url && <img className="drawn-sticker-preview" src={preview.url} alt="QR code preview" />}
      <FormActions
        submitLabel={submitLabel}
        disabled={!preview.url}
        onCancel={onCancel}
        onSubmit={() => onSubmit({ text, level, color, background })}
      />
    </div>
  )
}
