import type { FarColors } from '../../lib/farColors'

/** Says which of the picture's colors the loaded filaments can't get close to. */
export function FarColorsNote({
  far,
  onSuggest,
}: {
  far: FarColors | null
  /** Opens Suggest filaments; leave it out to hide the button. */
  onSuggest?: () => void
}) {
  if (!far) return null
  return (
    <p className="hint warn" role="note" data-testid="far-colors">
      Your filaments can’t mix anything close to{' '}
      {far.colors.map((c, i) => (
        <span key={c.name}>
          {i > 0 && ', '}
          <span className="far-swatch" style={{ background: c.hex }} aria-hidden="true" />
          {c.name}
        </span>
      ))}{' '}
      ({Math.max(1, Math.round(far.share * 100))}% of the sticker), so it prints as the nearest
      color there is. To match, add a filament nearer to it, or change the{' '}
      <strong>Object filament</strong>.
      {onSuggest && (
        <>
          {' '}
          <button type="button" className="btn ghost" onClick={onSuggest}>
            Suggest My Filaments…
          </button>
        </>
      )}
    </p>
  )
}
