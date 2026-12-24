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

export class ZipLimitError extends Error {
  constructor() {
    super('This file is too large to open: it unpacks to more than Spoolmark allows')
    this.name = 'ZipLimitError'
  }
}

/**
 * unzipSync that throws ZipLimitError before allocating anything past the
 * limits. The sizes come from the zip's own directory, which fflate also
 * allocates by, so an entry that understates its size is cut off there.
 * Entries the filter leaves out are never unpacked and don't count in bytes.
 */
export function unzipLimited(
  bytes: Uint8Array,
  filter?: UnzipFileFilter,
  limits = ZIP_LIMITS,
): Record<string, Uint8Array> {
  let entries = 0
  let total = 0
  return unzipSync(bytes, {
    filter: (file) => {
      if (++entries > limits.entries) throw new ZipLimitError()
      if (filter && !filter(file)) return false
      // A stored entry is copied at its packed size, whatever it claims.
      const size = file.compression === 0 ? file.size : file.originalSize
      total += size
      if (size > limits.entryBytes || total > limits.totalBytes) throw new ZipLimitError()
      return true
    },
  })
}
