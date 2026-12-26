import { useEffect, useRef, useState } from 'react'
import { exampleAssetUrl, parseExampleManifest, type Example } from '../lib/examples'
import { onDialogClosed } from './onDialogClosed'

const BASE = import.meta.env.BASE_URL

type Manifest = { state: 'loading' } | { state: 'error' } | { state: 'ready'; examples: Example[] }

/**
 * Example gallery: saved projects with photos of the real print. Opening one
 * loads it into the 3D view and pins its photos beside it (PrintPhotoPanel).
 */
export function ExampleGallery({
  open,
  onClose,
  onOpenExample,
  replacing,
}: {
  open: boolean
  onClose: () => void
  /** Load the example; rejects with a message when the project won't open. */
  onOpenExample: (example: Example) => Promise<void>
  /** What opening an example would replace, or null when nothing is open. */
  replacing: { modelName: string | null; stickers: number } | null
}) {
  const ref = useRef<HTMLDialogElement>(null)
  const [manifest, setManifest] = useState<Manifest>({ state: 'loading' })
  const [confirming, setConfirming] = useState<Example | null>(null)
  const [busy, setBusy] = useState<string | null>(null)
  const [error, setError] = useState<string | null>(null)

  useEffect(() => {
    const d = ref.current
    if (!d) return
    if (open && !d.open) d.showModal()
    else if (!open && d.open) d.close()
  }, [open])

  const close = () => {
    setConfirming(null)
    setError(null)
    onClose()
  }

  // Fetch the list each time the gallery opens, so new examples show up
  // without a reload while developing.
  useEffect(() => {
    if (!open) return
    let live = true
    fetch(exampleAssetUrl('manifest.json', BASE), { cache: 'no-cache' })
      .then((r) => (r.ok ? r.text() : Promise.reject(new Error(String(r.status)))))
      .then((text) => live && setManifest({ state: 'ready', examples: parseExampleManifest(text) }))
      .catch(() => live && setManifest({ state: 'error' }))
    return () => {
      live = false
    }
  }, [open])

  const openExample = async (example: Example) => {
    setBusy(example.id)
    setError(null)
    try {
      await onOpenExample(example)
      close()
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not open this example')
    } finally {
      setBusy(null)
      setConfirming(null)
    }
  }

  const choose = (example: Example) => {
    if (replacing && replacing.stickers > 0) setConfirming(example)
    else void openExample(example)
  }

  return (
    <dialog
      ref={ref}
      className="help-dialog example-gallery"
      aria-labelledby="example-gallery-title"
      onClose={onDialogClosed(close)}
      onClick={(e) => {
        if (e.target === e.currentTarget) close()
      }}
    >
      {open ? (
        <div className="example-gallery-body">
          <header className="help-dialog-head">
            <h2 id="example-gallery-title">Examples</h2>
            <button type="button" className="btn ghost" onClick={close}>
              Close
            </button>
          </header>
          <div className="example-gallery-content">
            <p className="hint">
              Real prints made with Spoolmark. <strong>Open in 3D</strong> loads the project with its
              filaments and pins the print photos beside the view, so you can turn the model and
              compare. Your own filaments come back when you close the example.
            </p>
            {error ? (
              <p className="example-gallery-error" role="alert">
                {error}
              </p>
            ) : null}
            {confirming && replacing ? (
              <div className="example-gallery-confirm" role="alertdialog" aria-labelledby="example-confirm-title">
                <h3 id="example-confirm-title">Replace model?</h3>
                <p>
                  Opening <strong>{confirming.title}</strong> removes the {replacing.stickers} sticker
                  {replacing.stickers === 1 ? '' : 's'} on {replacing.modelName ?? 'the current model'}.
                  This can't be undone. To keep them, cancel and use Save project first.
                </p>
                <div className="dialog-actions">
                  <button type="button" className="btn ghost" autoFocus onClick={() => setConfirming(null)}>
                    Cancel
                  </button>
                  <button
                    type="button"
                    className="btn primary"
                    disabled={busy !== null}
                    onClick={() => void openExample(confirming)}
                  >
                    Replace model
                  </button>
                </div>
              </div>
            ) : null}
            {manifest.state === 'loading' ? <p className="meta">Loading examples…</p> : null}
            {manifest.state === 'error' ? (
              <p className="meta">The example list couldn't be loaded.</p>
            ) : null}
            {manifest.state === 'ready' && manifest.examples.length === 0 ? (
              <p className="meta">No examples yet.</p>
            ) : null}
            {manifest.state === 'ready' && manifest.examples.length > 0 ? (
              <ul className="example-grid">
                {manifest.examples.map((ex) => {
                  const cover = ex.photos[0]
                  return (
                    <li key={ex.id} className="example-card">
                      <div className="example-card-photo">
                        {cover ? (
                          <img
                            src={exampleAssetUrl(cover.src, BASE)}
                            alt={cover.caption ?? `Print of ${ex.title}`}
                            loading="lazy"
                          />
                        ) : (
                          <span className="meta">No photo yet</span>
                        )}
                        {ex.photos.length > 1 ? (
                          <span className="example-card-count">{ex.photos.length} photos</span>
                        ) : null}
                      </div>
                      <div className="example-card-text">
                        <h3>{ex.title}</h3>
                        {ex.description ? <p>{ex.description}</p> : null}
                        {ex.printer ? <p className="meta">{ex.printer}</p> : null}
                        {ex.credit ? <p className="meta">{ex.credit}</p> : null}
                      </div>
                      <button
                        type="button"
                        className="btn primary"
                        disabled={busy !== null}
                        onClick={() => choose(ex)}
                      >
                        {busy === ex.id ? 'Opening…' : 'Open in 3D'}
                      </button>
                    </li>
                  )
                })}
              </ul>
            ) : null}
          </div>
        </div>
      ) : null}
    </dialog>
  )
}
