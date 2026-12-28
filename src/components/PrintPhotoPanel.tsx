import { useEffect, useRef, useState } from 'react'
import { exampleAssetUrl, type Example } from '../lib/examples'
import { onDialogClosed } from './onDialogClosed'

const BASE = import.meta.env.BASE_URL

/**
 * Photos of an example's real print (keyed by example id, so a new example
 * starts on its first photo), pinned over the top right of the 3D
 * view so the preview can be turned to match them.
 */
export function PrintPhotoPanel({ example, onClose }: { example: Example; onClose: () => void }) {
  const [index, setIndex] = useState(0)
  const [collapsed, setCollapsed] = useState(false)
  const [large, setLarge] = useState(false)
  const zoomRef = useRef<HTMLDialogElement>(null)
  const [zoomed, setZoomed] = useState(false)
  const photos = example.photos
  const photo = photos[Math.min(index, photos.length - 1)]

  useEffect(() => {
    const d = zoomRef.current
    if (!d) return
    if (zoomed && !d.open) d.showModal()
    else if (!zoomed && d.open) d.close()
  }, [zoomed])

  const step = (delta: number) => setIndex((i) => (i + delta + photos.length) % photos.length)

  if (collapsed) {
    return (
      <button
        type="button"
        className="print-photo-pill"
        onClick={() => setCollapsed(false)}
        aria-label={`Show print photos of ${example.title}`}
      >
        {photo ? <img src={exampleAssetUrl(photo.src, BASE)} alt="" /> : null}
        Print photo
      </button>
    )
  }

  return (
    <section
      className={`print-photo-panel${large ? ' large' : ''}`}
      aria-label={`Print photos: ${example.title}`}
    >
      <header className="print-photo-head">
        <div>
          <div className="print-photo-kicker">Example</div>
          <h2>{example.title}</h2>
        </div>
        <div className="print-photo-actions">
          <button
            type="button"
            className="btn ghost tiny"
            onClick={() => setLarge((v) => !v)}
            title={large ? 'Smaller photo' : 'Larger photo'}
            aria-pressed={large}
          >
            {large ? 'Smaller' : 'Larger'}
          </button>
          <button
            type="button"
            className="btn ghost tiny"
            onClick={() => setCollapsed(true)}
            title="Fold the photo away"
          >
            Hide
          </button>
        </div>
      </header>
      {photo ? (
        <figure className="print-photo-figure">
          <button
            type="button"
            className="print-photo-zoom"
            onClick={() => setZoomed(true)}
            title="Show full size"
          >
            <img src={exampleAssetUrl(photo.src, BASE)} alt={photo.caption ?? `Print of ${example.title}`} />
          </button>
          {photos.length > 1 || photo.caption ? (
            <figcaption>
              {photos.length > 1 ? (
                <button type="button" className="btn ghost tiny" onClick={() => step(-1)} aria-label="Previous photo">
                  ←
                </button>
              ) : null}
              <span>
                {photo.caption ?? ''}
                {photos.length > 1 ? (
                  <span className="meta">
                    {photo.caption ? ' · ' : ''}
                    {index + 1} of {photos.length}
                  </span>
                ) : null}
              </span>
              {photos.length > 1 ? (
                <button type="button" className="btn ghost tiny" onClick={() => step(1)} aria-label="Next photo">
                  →
                </button>
              ) : null}
            </figcaption>
          ) : null}
        </figure>
      ) : (
        <p className="meta">No print photo for this example yet.</p>
      )}
      {example.description || example.printer ? (
        <p className="print-photo-notes">
          {example.description}
          {example.description && example.printer ? ' ' : ''}
          {example.printer ? <span className="meta">{example.printer}</span> : null}
        </p>
      ) : null}
      <button type="button" className="btn ghost" onClick={onClose}>
        Close example
      </button>

      <dialog
        ref={zoomRef}
        className="print-photo-lightbox"
        aria-label="Print photo, full size"
        onClose={onDialogClosed(() => setZoomed(false))}
        onClick={() => setZoomed(false)}
      >
        {zoomed && photo ? (
          <img src={exampleAssetUrl(photo.src, BASE)} alt={photo.caption ?? `Print of ${example.title}`} />
        ) : null}
      </dialog>
    </section>
  )
}
