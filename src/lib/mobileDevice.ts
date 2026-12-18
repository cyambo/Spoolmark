/** A small screen, or a touch-only device (phones and tablets). */
const MOBILE_QUERY = '(max-width: 900px), (hover: none) and (pointer: coarse)'

/** Phones and tablets, which Spoolmark isn't made for. */
export function isMobileDevice(): boolean {
  return typeof window !== 'undefined' && !!window.matchMedia?.(MOBILE_QUERY).matches
}
