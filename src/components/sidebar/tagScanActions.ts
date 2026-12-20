import { useRef, useState } from 'react'
import type { AppStore } from '../../hooks/useAppStore'
import { NotPn532Error } from '../../lib/pn532'
import { dumpIsTigerTag, spoolFromDump, type ScannedSpool } from '../../lib/spoolTags'
import {
  acquireTagReaderPort,
  forgetTagReaderPort,
  isWebSerialSupported,
  scanTagOnPort,
} from '../../lib/tagScanner'
import { loadTigerTagTables, type TigerTagTables } from '../../lib/tigerTag'

/**
 * Scan a spool's NFC tag with a PN532 reader over USB (Web Serial), for
 * Scan tag… in My filaments. A scan ends with `scanned` set: the filament the
 * tag describes, which the Scanned tag dialog shows for the user to check
 * before it is saved.
 */
export function useTagScan(store: AppStore) {
  const [scanning, setScanning] = useState(false)
  const [scanned, setScanned] = useState<ScannedSpool | null>(null)
  const abortRef = useRef<AbortController | null>(null)
  /** The last port wasn't a PN532: the next scan opens the port picker. */
  const pickNextRef = useRef(false)

  const scan = async () => {
    if (!isWebSerialSupported()) {
      store.setStatus('Scanning tags needs Chrome or Edge on a computer. Use Import… for a tag file instead.')
      return
    }
    const abort = new AbortController()
    abortRef.current = abort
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
      store.setStatus(`Read a ${spool.format} tag: check it, then add it to My filaments`)
    } catch (err) {
      if (err instanceof NotPn532Error) {
        // Wrong port, or the board is in another mode: ask for the port next time.
        forgetTagReaderPort()
        pickNextRef.current = true
        store.setStatus(
          'No PN532 reader answered on that USB port. Set the board to serial (HSU) mode, then scan again and pick its port.',
        )
      } else if (err instanceof Error && err.name === 'AbortError') {
        store.setStatus('Tag scan cancelled')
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

  return {
    supported: isWebSerialSupported(),
    scanning,
    scan,
    cancel: () => abortRef.current?.abort(),
    scanned,
    close: () => setScanned(null),
  }
}

export type TagScan = ReturnType<typeof useTagScan>
