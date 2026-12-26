/** Files that arrive by drag and drop or paste. */

const IMAGE_TYPES = ['image/png', 'image/jpeg', 'image/webp', 'image/svg+xml']
const IMAGE_NAME = /\.(png|jpe?g|webp|svg)$/i

/** An image a sticker can be made from: the types the file picker offers. */
export function isStickerImage(file: { name: string; type: string }): boolean {
  return IMAGE_TYPES.includes(file.type) || IMAGE_NAME.test(file.name)
}

/** What to say about a dropped file that isn't a model, project or image. */
export function cannotOpenMessage(name: string): string {
  return `Can’t open ${name}: drop an STL, OBJ or 3MF model, a .spoolmark project, or a PNG, JPEG, WebP or SVG image`
}
