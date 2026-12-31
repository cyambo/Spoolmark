/**
 * What the last export said (slots, warnings), shown over the 3D view because
 * the Export window closes once the file has downloaded.
 */
export function ExportNotice({ message, onClose }: { message: string; onClose: () => void }) {
  return (
    <div className="demo-hint-area">
      <section className="demo-hint export-notice" aria-label="Export result">
        <button type="button" className="demo-hint-close" onClick={onClose} aria-label="Close this note">
          ×
        </button>
        <h2>Downloaded</h2>
        <p role="status">{message}</p>
      </section>
    </div>
  )
}
