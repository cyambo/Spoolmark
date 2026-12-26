/**
 * The build's side of the offline copy (public/sw.js): which files it keeps,
 * written into the service worker. Used by vite.config.ts, so it imports
 * nothing.
 */

const MARKER = /^const BUILD = .*\/\/ replaced at build$/m

/** Files the site never asks itself for: hosting, link previews, the worker. */
const NOT_KEPT = new Set(['CNAME', 'og-image.png', 'sw.js'])

/** `files` are paths under dist/, with forward slashes. */
export function writeOfflineFiles(source: string, files: string[], version: string): string {
  if (!MARKER.test(source)) throw new Error('sw.js has no line to write the file list into')
  const kept = files
    .filter((f) => !NOT_KEPT.has(f) && !f.endsWith('.map'))
    .sort()
    .map((f) => `./${f.split('/').map(encodeURIComponent).join('/')}`)
  const build = JSON.stringify({ version, files: kept })
  return source.replace(MARKER, () => `const BUILD = ${build} // replaced at build`)
}
