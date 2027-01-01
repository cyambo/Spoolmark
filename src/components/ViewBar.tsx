import { shortcut } from '../lib/shortcuts'

/** The short form shows in a narrow view, so the pills stay on one line. */
function Label({ long, short }: { long: string; short: string }) {
  return (
    <>
      <span className="view-pill-long">{long}</span>
      <span className="view-pill-short">{short}</span>
    </>
  )
}

/**
 * Reset view and the three view modes as pills beside Controls, so the view
 * can be changed without opening the View menu.
 */
export function ViewBar({
  fullColor,
  onFullColorChange,
  printPreview,
  onPrintPreviewChange,
  onResetView,
}: {
  fullColor: boolean
  onFullColorChange: (fullColor: boolean) => void
  printPreview: boolean
  onPrintPreviewChange: (printPreview: boolean) => void
  onResetView: () => void
}) {
  const modes = [
    {
      label: 'Standard',
      short: 'Standard',
      about: 'Your stickers in the colors your filaments will print.',
      key: shortcut('filamentColors'),
      on: !fullColor && !printPreview,
      select: () => {
        onFullColorChange(false)
        onPrintPreviewChange(false)
      },
    },
    {
      label: 'Full color',
      short: 'Full color',
      about: 'Each sticker in its own image colors, as the full-color GLB has it.',
      key: shortcut('fullColor'),
      on: fullColor,
      select: () => onFullColorChange(true),
    },
    {
      label: 'Print preview',
      short: 'Preview',
      about: 'An estimate of what your nozzle and layer height can print: fine detail can be lost.',
      key: shortcut('printPreview'),
      on: printPreview,
      select: () => onPrintPreviewChange(true),
    },
  ]
  return (
    <>
      <div className="view-pill">
        <button
          type="button"
          onClick={onResetView}
          aria-label="Reset view"
          title={`Reset view (${shortcut('resetView')})`}
        >
          <Label long="Reset view" short="Reset" />
        </button>
      </div>
      <div className="view-modes">
        <div className="view-pill" role="group" aria-label="View mode" aria-describedby="view-modes-help">
          {modes.map((m) => (
            <button key={m.label} type="button" aria-label={m.label} aria-pressed={m.on} onClick={m.select}>
              <Label long={m.label} short={m.short} />
            </button>
          ))}
        </div>
        {/* One box for all three, so they can be compared before picking. */}
        <div className="view-modes-help" id="view-modes-help" role="tooltip">
          <dl>
            {modes.map((m) => (
              <div key={m.label}>
                <dt>
                  {m.label} <kbd>{m.key}</kbd>
                </dt>
                <dd>{m.about}</dd>
              </div>
            ))}
          </dl>
        </div>
      </div>
    </>
  )
}
