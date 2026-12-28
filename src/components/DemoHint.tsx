/**
 * A small card while the demo is open: says what the visitor is looking at and
 * offers the two next steps (the tour, or their own model). It sits along the
 * bottom of the 3D view, clear of the demo's stickers, or under the view on a
 * phone, and the visitor can close it.
 */
export function DemoHint({
  onTour,
  onOpenModel,
  onClose,
}: {
  onTour: () => void
  onOpenModel: () => void
  onClose: () => void
}) {
  return (
    <div className="demo-hint-area">
      <section className="demo-hint" aria-label="About the demo">
        <button type="button" className="demo-hint-close" onClick={onClose} aria-label="Close this note">
          ×
        </button>
        <h2>Flat images, turned into print layers</h2>
        <p>
          The logo and the text are flat images, mixed from four filaments: cyan, magenta, yellow
          and white, and both are sunk in flush with the mug. Drag to turn the mug.
        </p>
        <div className="demo-hint-actions">
          <button type="button" className="btn primary" onClick={onOpenModel}>
            Open my model
          </button>
          <button type="button" className="btn" onClick={onTour}>
            Take the tour
          </button>
        </div>
      </section>
    </div>
  )
}
