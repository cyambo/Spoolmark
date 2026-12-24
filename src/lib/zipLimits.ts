import { unzipSync, type UnzipFileFilter } from 'fflate'

/**
 * Limits on what a zip the user opens (a project, or a 3MF model) may unpack
 * to. A small zip can unpack to about a thousand times its size, which would
 * run the tab out of memory. They are far above any real file: a model or image past about
 * 380 MiB can't be held as a data URL anyway.
 */
export const ZIP_LIMITS = {
  entries: 10_000,
  entryBytes: 512 * 1024 * 1024,
  totalBytes: 1024 * 1024 * 1024,
}

/** A zip Spoolmark won't open. The message says why, for the user. */
export class ZipRefusedError extends Error {
  constructor(message: string) {
    super(message)
    this.name = 'ZipRefusedError'
  }
}

const tooLarge = () =>
  new ZipRefusedError('This file is too large to open: it unpacks to more than Spoolmark allows')

/**
 * unzipSync that throws ZipRefusedError on two entries of one name (another
 * reader might take the other one, so one file, with one hash, would show
 * different things), and before allocating anything past the limits. The sizes come from the zip's own directory, which fflate also
 * allocates by, so an entry that understates its size is cut off there.
 * Entries the filter leaves out are never unpacked and don't count in bytes.
 */
export function unzipLimited(
  bytes: Uint8Array,
  filter?: UnzipFileFilter,
  limits = ZIP_LIMITS,
  /** Names that give the same key are the same entry to whoever reads them. */
  nameKey: (name: string) => string = (name) => name,
): Record<string, Uint8Array> {
  let entries = 0
  let total = 0
  const names = new Set<string>()
  return unzipSync(bytes, {
    filter: (file) => {
      if (++entries > limits.entries) throw tooLarge()
      const key = nameKey(file.name)
      if (names.has(key)) {
        throw new ZipRefusedError('This file is not safe to open: it holds two files of the same name')
      }
      names.add(key)
      if (filter && !filter(file)) return false
      // A stored entry is copied at its packed size, whatever it claims.
      const size = file.compression === 0 ? file.size : file.originalSize
      total += size
      if (size > limits.entryBytes || total > limits.totalBytes) throw tooLarge()
      return true
    },
  })
}
