/**
 * Where a mesh crosses one height: the outline of that layer, as pairs of
 * points for line segments. `triangles` is nine numbers each.
 */
export function sliceOutline(
  triangles: ArrayLike<number>,
  up: readonly [number, number, number],
  height: number,
): number[] {
  const out: number[] = []
  const length = Math.hypot(...up) || 1
  const d = [0, 0, 0]
  for (let o = 0; o + 8 < triangles.length; o += 9) {
    for (let k = 0; k < 3; k++) {
      const p = o + k * 3
      d[k] = (triangles[p]! * up[0] + triangles[p + 1]! * up[1] + triangles[p + 2]! * up[2]) / length - height
    }
    const above = d.map((v) => v > 0)
    if (above[0] === above[1] && above[1] === above[2]) continue
    // Two of the three edges cross the height.
    for (let k = 0; k < 3; k++) {
      const n = (k + 1) % 3
      if (above[k] === above[n]) continue
      const t = d[k]! / (d[k]! - d[n]!)
      for (let axis = 0; axis < 3; axis++) {
        const a = triangles[o + k * 3 + axis]!
        out.push(a + (triangles[o + n * 3 + axis]! - a) * t)
      }
    }
  }
  return out
}
