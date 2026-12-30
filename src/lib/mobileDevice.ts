/**
 * Screens Spoolmark isn't made for: phones and tablets (touch only), and
 * windows too small for its three columns and the menus over the view.
 */
const UNSUPPORTED_QUERY = '(max-width: 1279px), (max-height: 599px), (hover: none) and (pointer: coarse)'

export function isUnsupportedScreen(): boolean {
  return typeof window !== 'undefined' && !!window.matchMedia?.(UNSUPPORTED_QUERY).matches
}
