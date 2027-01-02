import { useState } from 'react'
import type { AppStore } from '../../hooks/useAppStore'
import { downloadBlob } from '../../lib/download'
import {
  LIBRARY_FILE_NAME,
  LIBRARY_MIME,
  readFilamentFile,
  serializeFilamentLibrary,
  type FilamentFile,
} from '../../lib/filamentLibrary'
import { HUEFORGE_FILE_NAME, serializeHueForge } from '../../lib/filamentInterchange'
import {
  importClashes,
  MAX_MY_FILAMENTS,
  type ClashChoice,
  type MyFilament,
} from '../../lib/myFilaments'
import { filamentToOpenPrintTag, openPrintTagFileName } from '../../lib/openPrintTag'
import { loadTigerTagTables } from '../../lib/tigerTag'
import type { PendingImport } from './ImportClashDialog'

const spools = (n: number) => `${n} ${n === 1 ? 'filament' : 'filaments'}`

/**
 * Exporting and importing My filaments, shared by the Filaments panel and the
 * My filaments window. Render an ImportClashDialog with `clashDialog`.
 */
export function useMyFilamentFiles(store: AppStore) {
  const [importAsk, setImportAsk] = useState<PendingImport | null>(null)

  const finishImport = (
    { fileName, read }: { fileName: string; read: FilamentFile },
    choices?: Record<string, ClashChoice>,
  ) => {
    const { imported, skipped, dropped } = store.importMyFilaments(read.filaments, choices)
    store.setStatus(
      !imported
        ? dropped
          ? `My filaments is full: ${fileName} was not imported`
          : skipped
            ? `Skipped ${spools(skipped)}: My filaments is unchanged`
            : `${fileName} has no filaments to import`
        : dropped
          ? `Imported ${imported} of ${read.filaments.length} filaments (My filaments is full)`
          : (read.kind === 'openprinttag' || read.kind === 'flipper'
              ? `Imported ${read.filaments[0].name} from ${read.kind === 'flipper' ? 'a Flipper NFC file' : 'an OpenPrintTag file'} into My filaments`
              : `Imported ${spools(imported)} into My filaments`) +
            (skipped ? ` · ${skipped} skipped` : '') +
            ('left' in read && read.left ? ` · ${read.left} in the file left out` : '') +
            ('cut' in read && read.cut ? ` · only the first ${MAX_MY_FILAMENTS} were read` : ''),
    )
  }

  return {
    exportList: (list: readonly MyFilament[]) => {
      const json = serializeFilamentLibrary(list)
      downloadBlob(new Blob([json], { type: LIBRARY_MIME }), LIBRARY_FILE_NAME)
      store.setStatus(`Exported ${spools(list.length)}`)
    },
    exportHueForge: (list: readonly MyFilament[]) => {
      const json = serializeHueForge(list)
      downloadBlob(new Blob([json], { type: LIBRARY_MIME }), HUEFORGE_FILE_NAME)
      store.setStatus(`Exported ${spools(list.length)} for HueForge`)
    },
    exportTag: (entry: MyFilament) => {
      try {
        const bytes = filamentToOpenPrintTag(entry)
        downloadBlob(
          new Blob([bytes as BlobPart], { type: 'application/octet-stream' }),
          openPrintTagFileName(entry),
        )
        store.setStatus(`Exported ${entry.name} as an OpenPrintTag file`)
      } catch (err) {
        store.notify(err instanceof Error ? err.message : `Could not export ${entry.name}`)
      }
    },
    importFile: (file: File) => {
      void file
        .arrayBuffer()
        .then(async (buffer) => {
          // A Flipper's TigerTag file needs the registry's names, as a scan does.
          const tigerTag = file.name.toLowerCase().endsWith('.nfc')
            ? await loadTigerTagTables().catch(() => undefined)
            : undefined
          const read = readFilamentFile(new Uint8Array(buffer), { tigerTag })
          const pending = { fileName: file.name, read }
          const clashes = importClashes(store.myFilaments, read.filaments)
          if (clashes.length) setImportAsk({ ...pending, clashes })
          else finishImport(pending)
        })
        .catch((err: unknown) =>
          store.notify(`${file.name}: ${err instanceof Error ? err.message : 'could not import it'}`),
        )
    },
    clashDialog: {
      pending: importAsk,
      onImport: (choices: Record<string, ClashChoice>) => {
        if (importAsk) finishImport(importAsk, choices)
        setImportAsk(null)
      },
      onClose: () => setImportAsk(null),
    },
  }
}
