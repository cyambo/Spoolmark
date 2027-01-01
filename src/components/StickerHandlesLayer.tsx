import { forwardRef } from 'react'
import { TURN_SNAP_DEG } from '../lib/stickerHandles'

/**
 * The drawing over the 3D view that StickerHandles fills in: the selected
 * sticker's outline (dashed where it runs round the back), a handle at each
 * corner and the rotate knob.
 */
export const StickerHandlesLayer = forwardRef<SVGSVGElement>(function StickerHandlesLayer(_, ref) {
  return (
    <svg ref={ref} className="sticker-handles" aria-hidden="true">
      <path className="sticker-outline-back" />
      <path className="sticker-outline" />
      <path className="sticker-stalk" />
      {[0, 1, 2, 3].map((i) => (
        <circle key={i} className="sticker-handle sticker-handle-scale" data-corner={i} r={6}>
          <title>Drag to resize</title>
        </circle>
      ))}
      <circle className="sticker-handle sticker-handle-turn" r={7}>
        <title>{`Drag to rotate (Shift: ${TURN_SNAP_DEG}° steps)`}</title>
      </circle>
    </svg>
  )
})
