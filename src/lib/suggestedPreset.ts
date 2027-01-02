/**
 * Which Mix colors card in Choose colors to suggest: of those that keep the
 * picture, one that prints clean where any does, showing nearly as many of the
 * image's colors as the richest, with the fewest mixes (fewer slots and color
 * changes).
 */
export type PresetCard = { maxColors: number; colours: number; clean: boolean; shapesLost: boolean }

/** A card with this share of the most colors is nearly as rich. */
const RICH_ENOUGH = 0.75

export function suggestedPreset(cards: readonly PresetCard[]): number | null {
  let pool = cards.filter((c) => c.colours > 0 && !c.shapesLost)
  if (!pool.length) return null
  const most = Math.max(...pool.map((c) => c.colours))
  pool = pool.filter((c) => c.colours >= most * RICH_ENOUGH)
  const clean = pool.filter((c) => c.clean)
  if (clean.length) pool = clean
  return Math.min(...pool.map((c) => c.maxColors))
}
