import type { AppStore } from '../../hooks/useAppStore'
import { CMYKW_SET } from '../../lib/filamentQuestion'
import { MIN_FILAMENTS } from '../../lib/limits'
import { ColourPickFilaments } from './ColourPickFilaments'
import type { Td1Scan } from './filamentActions'
import type { TagScan } from './tagScanActions'
import type { OpenHelp } from './ui'

/**
 * The first page of Choose colors while the filaments are still the starter
 * set: what's loaded decides how the picture prints, so ask before showing it.
 */
export function FilamentQuestion({
  store,
  step,
  onPick,
  onAnswered,
  onCancel,
  td1,
  tags,
  onHelp,
}: {
  store: AppStore
  step: 'question' | 'pick'
  onPick: () => void
  onAnswered: () => void
  onCancel: () => void
  td1: Td1Scan
  tags: TagScan
  onHelp: OpenHelp
}) {
  const loadCommon = () => {
    store.loadFilamentSet(
      CMYKW_SET.map(([name, color]) => ({ id: '', name, color, source: 'manual' as const })),
      'Loaded white, cyan, magenta, yellow and black',
    )
    onAnswered()
  }

  return (
    <div className="colour-pick-body filament-question">
      <div className="colour-pick-head">
        <h2 id="colour-pick-title">What’s loaded in your printer?</h2>
      </div>
      {step === 'question' ? (
        <>
          <p className="meta">
            The picture prints as mixes of your filaments, so the previews only mean something with
            the right ones.
          </p>
          <div className="filament-question-choices">
            <button type="button" className="btn primary" onClick={onPick} autoFocus>
              Pick my spools
            </button>
            <button type="button" className="btn" onClick={loadCommon}>
              White, cyan, magenta, yellow, black
            </button>
            <button
              type="button"
              className="btn"
              onClick={() => {
                store.confirmFilaments()
                onAnswered()
              }}
            >
              White, black, red
            </button>
            <button type="button" className="btn ghost" onClick={onAnswered}>
              Just show me
            </button>
          </div>
        </>
      ) : (
        <>
          <p className="meta">
            Add your spools, then remove any you don’t have. The first one you keep as the object
            filament is what the model prints in.
          </p>
          <ul className="filament-question-loaded" aria-label="Loaded filaments">
            {store.filaments.map((f) => (
              <li key={f.id}>
                <span className="swatch static mini" style={{ background: f.color }} aria-hidden />
                {f.name}
                <button
                  type="button"
                  className="btn ghost"
                  aria-label={`Remove ${f.name}`}
                  disabled={store.filaments.length <= MIN_FILAMENTS}
                  onClick={() => store.removeFilament(f.id)}
                >
                  ×
                </button>
              </li>
            ))}
          </ul>
          <ColourPickFilaments store={store} td1={td1} tags={tags} onHelp={onHelp} startOpen />
        </>
      )}
      <div className="colour-pick-actions">
        <button type="button" className="btn ghost" onClick={onCancel}>
          Cancel
        </button>
        {step === 'pick' && (
          <button type="button" className="btn primary" onClick={onAnswered}>
            Show my colors
          </button>
        )}
      </div>
    </div>
  )
}
