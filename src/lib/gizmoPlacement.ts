/**
 * Where the axis gizmo goes: the view's upper right corner, moved down only
 * past whatever reaches into it (a menu or the sticker bar in a narrow view).
 */

export interface Box {
  left: number
  right: number
  top: number
  bottom: number
}

/** Room left between the gizmo and what pushed it down. */
const GAP = 6

export function gizmoTop(corner: Box, blockers: Box[]): number {
  const height = corner.bottom - corner.top
  let top = corner.top
  // From the highest down, so one move can run it into the next.
  for (const b of [...blockers].sort((a, c) => a.top - c.top)) {
    const beside = b.right <= corner.left || b.left >= corner.right
    if (!beside && b.top < top + height && b.bottom > top) top = b.bottom + GAP
  }
  return top
}
