/** Limits shared across the app. A leaf module: it imports nothing. */

/** Most filaments a project can have. */
export const MAX_FILAMENTS = 16
/** Fewest: the object plus one sticker colour. */
export const MIN_FILAMENTS = 2

/** Most colours (pure filaments and mixes) one sticker can use. */
export const MAX_MIX_COLORS = 32

/**
 * Image alpha (0–255) from which a pixel or cell prints. Fainter pixels
 * (anti-aliased edges, soft shadows) are left out of the sticker, its preview
 * and its colour match alike.
 */
export const PRINT_ALPHA_MIN = 24
