import { forwardRef } from 'react'

/**
 * The drawing over the 3D view that StickerHandles fills in: each selected
 * sticker's outline (dashed where it runs round the back), a handle at each
 * corner and the rotate knob.
 */
export const StickerHandlesLayer = forwardRef<SVGSVGElement>(function StickerHandlesLayer(_, ref) {
  return <svg ref={ref} className="sticker-handles" aria-hidden="true" />
})
