import { LOGO_OFFSET, LOGO_PATH } from '../lib/brandLogo'

/**
 * The Spoolmark logo: a filament roll unwinding, with an M stamped on it.
 * Drawn in the current text colour. A copy is at public/logo.svg; the
 * favicon (public/favicon.svg) is the same roll without the M.
 */
export function BrandLogo({ className }: { className?: string }) {
  return (
    <svg
      className={className}
      viewBox="0 0 271 271"
      fill="currentColor"
      aria-hidden="true"
      focusable="false"
    >
      <g transform={`translate(${LOGO_OFFSET[0]},${LOGO_OFFSET[1]})`}>
        <path d={LOGO_PATH} />
      </g>
    </svg>
  )
}
