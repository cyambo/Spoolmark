/**
 * The icon picker's logic: searching the Phosphor catalog and turning one of
 * its filled icons into the SVG that becomes an image sticker.
 */

export type IconInfo = { name: string; tags: readonly string[] }

/** Every word of the search must appear in the icon's name or one of its tags. */
export function searchIcons<T extends IconInfo>(icons: readonly T[], query: string): T[] {
  const words = query.toLowerCase().split(/[\s-]+/).filter(Boolean)
  return icons.filter((icon) => {
    // Tags such as "*new*" are the catalog's own notes, not search words.
    const text = [icon.name, ...icon.tags.filter((t) => !t.startsWith('*'))]
      .join(' ')
      .toLowerCase()
      .replaceAll('-', ' ')
    return words.every((w) => text.includes(w))
  })
}

export type Box = { x: number; y: number; width: number; height: number }

/**
 * The icon's SVG in one color. `bounds` is what the drawing covers: the
 * viewBox is cut to it, so the sticker's W and H are the icon's own size and
 * not the margin around it.
 */
export function iconSvg(svg: string, color: string, bounds?: Box): string {
  const painted = svg.replace('fill="currentColor"', `fill="${color}"`)
  if (!bounds || !(bounds.width > 0) || !(bounds.height > 0)) return painted
  const { x, y, width, height } = bounds
  return painted.replace(/viewBox="[^"]*"/, `viewBox="${x} ${y} ${width} ${height}"`)
}

/**
 * The color a new icon sticker gets: the first filament that would show against
 * the object, or black when there is none.
 */
export function defaultIconColor(
  filaments: readonly { color: string }[],
  objectColor: string | undefined,
): string {
  const object = objectColor?.toLowerCase()
  return filaments.find((f) => f.color.toLowerCase() !== object)?.color ?? '#000000'
}

/**
 * Where an arrow key takes the selection in a grid of `count` icons laid out
 * `columns` wide. It stays put at an edge, and Down into a short last row lands
 * on its last icon. Null for any other key.
 */
export function gridStep(index: number, key: string, columns: number, count: number): number | null {
  switch (key) {
    case 'ArrowLeft':
      return Math.max(0, index - 1)
    case 'ArrowRight':
      return Math.min(count - 1, index + 1)
    case 'ArrowUp':
      return index >= columns ? index - columns : index
    case 'ArrowDown': {
      const lastRow = Math.floor((count - 1) / columns)
      return Math.floor(index / columns) < lastRow ? Math.min(count - 1, index + columns) : index
    }
    default:
      return null
  }
}
