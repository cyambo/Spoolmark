/** Which of the two sidebars are hidden. */
export type CollapsedSidebars = { left: boolean; right: boolean }

export const SIDEBARS_SHOWN: CollapsedSidebars = { left: false, right: false }

/** A stored or restored value as a choice, or null when it isn't one. */
export function sanitizeCollapsedSidebars(v: unknown): CollapsedSidebars | null {
  if (typeof v !== 'object' || v === null) return null
  const { left, right } = v as Record<string, unknown>
  return typeof left === 'boolean' && typeof right === 'boolean' ? { left, right } : null
}
