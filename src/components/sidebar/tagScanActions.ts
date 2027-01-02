import { useRef, useState } from 'react'
import type { AppStore } from '../../hooks/useAppStore'
import { MAX_FILAMENTS } from '../../lib/limits'
import { upsertMyFilaments } from '../../lib/myFilaments'
import { NotFlipperError } from '../../lib/flipperScanner'
import { NotPn532Error } from '../../lib/pn532'
import { dumpIsTigerTag, spoolFromDump, type ScannedSpool } from '../../lib/spoolTags'
import {
  acquireTagReaderPort,
  forgetTagReaderPort,
  isWebSerialSupported,
  scanTagOnPort,
} from '../../lib/tagScanner'
import { loadTigerTagTables, type TigerTagTables } from '../../lib/tigerTag'
import type { Filament } from '../../types'

/**
 * One NFC tag scanner for the whole app, as useTd1Scan is for the TD-1: the
 * Filaments panel, Add filament… in Choose colors and a sticker's Change
 * color… all scan through it, beside their TD-1 buttons. A scan reads a
 * spool's tag with a PN532 reader or a Flipper Zero over USB (Web Serial) and
 * sets `scanned`:
 * the filament the tag describes, which the Scanned filament dialog shows
 * for the user to check before `add` puts it in the project.
 */
export function useTagScan(store: AppStore) {
  const [scanning, setScanning] = useState(false)
  const [scanned, setScanned] = useState<ScannedSpool | null>(null)
  const abortRef = useRef<AbortController | null>(null)
  /** What the place that started the scan does with the new filament. */
  const onAddedRef = useRef<((f: Filament) => void) | undefined>(undefined)
  /** The scan was started to save a spool only, not to add it to the project. */
  const [libraryOnly, setLibraryOnly] = useState(false)
  /** No reader answered on the last port: the next scan opens the port picker. */
  const pickNextRef = useRef(false)

  const scan = async (options: { onAdded?: (f: Filament) => void; libraryOnly?: boolean } = {}) => {
    if (!isWebSerialSupported()) {
      store.setStatus('Scanning tags needs Chrome or Edge on a computer')
      return
    }
    if (!options.libraryOnly && store.filaments.length >= MAX_FILAMENTS) {
      store.setStatus(`Maximum ${MAX_FILAMENTS} filaments`)
      return
    }
    setLibraryOnly(!!options.libraryOnly)
    const abort = new AbortController()
    abortRef.current = abort
    onAddedRef.current = options.onAdded
    setScanning(true)
    const forcePrompt = pickNextRef.current
    pickNextRef.current = false
    store.setStatus('Pick the tag reader’s USB port…')
    try {
      const port = await acquireTagReaderPort({ forcePrompt })
      store.setStatus('Connecting to the tag reader…')
      const dump = await scanTagOnPort(port, {
        signal: abort.signal,
        timeoutMs: 60000,
        onStatus: (message) => store.setStatus(message),
      })
      let tigerTag: TigerTagTables | undefined
      if (dumpIsTigerTag(dump)) {
        // Without the names the tag still reads; its notes say what is missing.
        tigerTag = await loadTigerTagTables().catch(() => undefined)
      }
      const spool = spoolFromDump(dump, { tigerTag })
      setScanned(spool)
      store.setStatus(`Read a ${spool.format} tag: check it, then add it`)
    } catch (err) {
      if (err instanceof NotFlipperError) {
        forgetTagReaderPort()
        pickNextRef.current = true
        store.setStatus(
          'The Flipper didn’t answer. Close qFlipper and other serial apps, then scan again and pick its port.',
        )
      } else if (err instanceof NotPn532Error) {
        // Wrong port, or the board is in another mode: ask for the port next time.
        forgetTagReaderPort()
        pickNextRef.current = true
        store.setStatus(
          'No PN532 reader answered on that USB port. Set the board to serial (HSU) mode, then scan again and pick its port.',
        )
      } else if (err instanceof Error && err.name === 'AbortError') {
        store.setStatus('Tag scan canceled')
      } else if (err instanceof DOMException && err.name === 'NotFoundError') {
        store.setStatus('No USB port picked')
      } else {
        store.setStatus(err instanceof Error ? err.message : 'Tag scan failed')
      }
    } finally {
      if (abortRef.current === abort) abortRef.current = null
      setScanning(false)
    }
  }

  /** Add the checked filament to the project, and to My filaments when asked. */
  const add = (filament: Omit<Filament, 'id'>, saveToMine: boolean) => {
    if (libraryOnly) {
      store.changeMyFilaments(upsertMyFilaments(store.myFilaments, [{ ...filament, id: '' }]))
      store.setStatus(`Saved ${filament.name} to My filaments`)
      setScanned(null)
      return
    }
    if (store.filaments.length >= MAX_FILAMENTS) {
      store.setStatus(`Maximum ${MAX_FILAMENTS} filaments`)
      return
    }
    const added = store.addFilament(filament)
    if (saveToMine) store.saveToMyFilaments([added])
    onAddedRef.current?.(added)
    onAddedRef.current = undefined
    store.setStatus(saveToMine ? `Added ${filament.name} and saved it to My filaments` : `Added ${filament.name}`)
    setScanned(null)
  }

  return {
    supported: isWebSerialSupported(),
    scanning,
    scan,
    cancel: () => abortRef.current?.abort(),
    scanned,
    libraryOnly,
    add,
    close: () => {
      onAddedRef.current = undefined
      setScanned(null)
    },
  }
}

export type TagScan = ReturnType<typeof useTagScan>
