// Files the operating system asks the app to open. No Electron import, so it is
// tested in Node.
import path from 'node:path'
import { fileURLToPath } from 'node:url'

/** What the installers register: projects and the models the app reads. */
export const MODEL_EXTENSIONS = ['stl', 'obj', '3mf']
export const OPEN_EXTENSIONS = ['spoolmark', ...MODEL_EXTENSIONS]

/**
 * The file to open from a command line (Windows and Linux pass it there), or
 * null. The line also holds the program, switches and, run from source, ".".
 */
export function fileFromArgs(argv, cwd) {
  const file = argv
    .slice(1)
    // Linux desktops may name the file by URL.
    .map((arg) => (arg.startsWith('file://') ? fileURLToPath(arg) : arg))
    .findLast((arg) => !arg.startsWith('-') && OPEN_EXTENSIONS.includes(path.extname(arg).slice(1).toLowerCase()))
  return file ? path.resolve(cwd, file) : null
}
