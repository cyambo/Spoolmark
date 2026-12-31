/**
 * The name a project is saved under: asked for on the first save and by
 * Save project as…, or taken from the file it was opened from.
 */

const EXTENSION = /\.spoolmark$/i

/**
 * A typed or opened file name as a project name: no extension, and nothing a
 * file system refuses. Empty when there is nothing left to use.
 */
export function cleanProjectName(input: string): string {
  return input
    .trim()
    .replace(EXTENSION, '')
    // eslint-disable-next-line no-control-regex
    .replace(/[\\/:*?"<>|\u0000-\u001f]+/g, '-')
    // A leading dot would hide the file; Windows drops a trailing one.
    .replace(/^[.\s]+|[.\s]+$/g, '')
}
