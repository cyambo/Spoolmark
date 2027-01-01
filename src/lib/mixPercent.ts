/**
 * Whole percentages for a mix's ratios that add up to 100. Rounding each on
 * its own shows a 62.5 / 37.5 mix as 63% + 38%.
 */
export function mixPercents(ratios: readonly number[]): number[] {
  const total = ratios.reduce((s, r) => s + r, 0)
  if (!(total > 0)) return ratios.map(() => 0)
  const exact = ratios.map((r) => (r / total) * 100)
  const out = exact.map(Math.floor)
  const short = 100 - out.reduce((s, p) => s + p, 0)
  // The points left over go to the largest fractions, the earlier one on a tie.
  exact
    .map((e, i) => ({ i, part: e - out[i]! }))
    .sort((a, b) => b.part - a.part || a.i - b.i)
    .slice(0, short)
    .forEach(({ i }) => out[i]!++)
  return out
}
