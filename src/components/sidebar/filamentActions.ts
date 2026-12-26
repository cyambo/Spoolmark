import { useRef, useState } from 'react'
import type { AppStore } from '../../hooks/useAppStore'
import { useTd1sEnabled } from '../../hooks/usePreferences'
import {
  acquireTd1sPort,
  getGrantedTd1sPorts,
  isWebSerialSupported,
  readTd1sOnce,
  TD1S_WRONG_PORT,
} from '../../lib/td1s'
import type { Filament } from '../../types'
import { findLoadedFilament, type MyFilament } from '../../lib/myFilaments'
import { MAX_FILAMENTS } from '../../lib/limits'

/** A filament just added from a TD-1 scan, shown in the Imported filament dialog. */
export type ImportedFilament = {
  id: string
  defaultName: string
  name: string
  color: string
  td: number
  hasColor: boolean
  material: string
  brand: string
}

/** TD in mm from user text: positive finite number, else unset (estimated). */
export function parseTd(text: string): number | undefined {
  const v = Number(text.trim().replace(',', '.'))
  return text.trim() !== '' && Number.isFinite(v) && v > 0 ? v : undefined
}

/** Add a FilamentColors swatch (or find it if already added). Null when full. */
export function addLibraryFilament(store: AppStore, filament: Omit<Filament, 'id'>): Filament | null {
  const existing =
    filament.libraryId != null
      ? store.filaments.find((f) => f.libraryId === filament.libraryId)
      : undefined
  if (existing) {
    store.setStatus(`${filament.name} is already in your filaments`)
    return existing
  }
  if (store.filaments.length >= MAX_FILAMENTS) {
    store.setStatus(`Maximum ${MAX_FILAMENTS} filaments`)
    return null
  }
  return store.addFilament(filament)
}

/** Add a spool from My filaments (or find it if already loaded). Null when full. */
export function addMyFilament(store: AppStore, entry: MyFilament): Filament | null {
  const existing = findLoadedFilament(store.filaments, entry)
  if (existing) {
    store.setStatus(`${entry.name} is already in your filaments`)
    return existing
  }
  if (store.filaments.length >= MAX_FILAMENTS) {
    store.setStatus(`Maximum ${MAX_FILAMENTS} filaments`)
    return null
  }
  const { id: _id, ...fields } = entry
  const added = store.addFilament(fields)
  store.setStatus(`Added ${entry.name} from My filaments`)
  return added
}

/**
 * One TD-1 scanner for the whole app: the Filaments panel and a sticker's
 * Change color… both scan through it, so only one scan runs at a time.
 */
export function useTd1Scan(store: AppStore) {
  const [scanning, setScanning] = useState(false)
  // The scan buttons show only with TD-1S turned on in Preferences or the setup.
  const enabled = useTd1sEnabled()
  const abortRef = useRef<AbortController | null>(null)
  const [imported, setImported] = useState<ImportedFilament | null>(null)

  /** The last reused port was wrong: the next scan opens the USB port picker. */
  const pickNextRef = useRef(false)

  /**
   * Scan one reading. Reuses the TD-1 port Chrome already allows, and opens
   * the USB port picker when there is none. If the reused port won't open,
   * the picker opens straight away; if it stays silent, the next scan opens it.
   */
  const scan = async (options: {
    /** Name for the new filament; a default from the reading when empty. */
    name?: string
    /** Color to use when the unit has no color sensor (TD-0). */
    fallbackColor?: string
    /** Gets the new filament. */
    onAdded?: (f: Filament) => void
    /** Take the reading only: nothing is added to the project. */
    onRead?: (f: Omit<Filament, 'id'>) => void
  } = {}) => {
    if (!isWebSerialSupported()) {
      store.setStatus('Web Serial needs Chrome or Edge on desktop')
      return
    }
    const abort = new AbortController()
    abortRef.current = abort
    setScanning(true)
    const onStatus = (message: string) => store.setStatus(message)
    const forcePrompt = pickNextRef.current
    pickNextRef.current = false
    store.setStatus(
      forcePrompt
        ? 'Pick the TD-1 USB serial port (cu.usbmodem… on Mac)…'
        : 'Connecting to TD-1 over USB…',
    )
    const read = async (pick: boolean) => {
      const port = await acquireTd1sPort({ forcePrompt: pick, onStatus })
      return readTd1sOnce(port, { timeoutMs: 60000, signal: abort.signal, onStatus })
    }
    try {
      const reused = !forcePrompt && (await getGrantedTd1sPorts()).length > 0
      let m: Awaited<ReturnType<typeof readTd1sOnce>>
      try {
        m = await read(forcePrompt)
      } catch (err) {
        if (!reused || !(err instanceof Error) || err.name !== TD1S_WRONG_PORT) throw err
        if (/^No data/.test(err.message)) {
          // A minute has passed, so the browser won't open the picker now.
          pickNextRef.current = true
          throw new Error(
            'No data from that USB port. Click Scan with TD-1 (USB) again to pick the TD-1’s port.',
          )
        }
        // The port the browser remembered won't open: ask for the TD-1's port.
        store.setStatus('That USB port didn’t open. Pick the TD-1’s port…')
        m = await read(true)
      }
      // TD-0 measures TD only: keep the fallback color.
      const color = m.hasColor ? m.color : (options.fallbackColor ?? '#C45C26').toUpperCase()
      const name =
        options.name?.trim() || (m.hasColor ? `TD-1S ${m.color}` : `TD-0 TD ${m.td}`)
      const reading = { name, color, td: m.td, source: 'td1s' as const }
      if (options.onRead) {
        options.onRead(reading)
      } else {
        const added = store.addFilament(reading)
        options.onAdded?.(added)
        setImported({
          id: added.id,
          defaultName: name,
          name,
          color,
          td: m.td,
          hasColor: m.hasColor,
          material: '',
          brand: '',
        })
      }
      store.setStatus(
        m.hasColor
          ? `Scanned ${m.color} · TD ${m.td}`
          : `Scanned TD ${m.td} (no color sensor — set the color by hand)`,
      )
    } catch (err) {
      // A port that won't open or stays silent: let the next scan pick another.
      if (err instanceof Error && err.name === TD1S_WRONG_PORT) pickNextRef.current = true
      if (err instanceof Error && err.name === 'AbortError') {
        store.setStatus('TD-1 scan canceled')
      } else if (err instanceof DOMException && err.name === 'NotFoundError') {
        store.setStatus(
          'No serial port selected. If the TD-1 showed as Paired with Connect disabled, Cancel and click Scan with TD-1 (USB) again.',
        )
      } else {
        store.setStatus(err instanceof Error ? err.message : 'TD-1S scan failed')
      }
    } finally {
      if (abortRef.current === abort) abortRef.current = null
      setScanning(false)
    }
  }

  return {
    enabled,
    scanning,
    scan,
    cancel: () => abortRef.current?.abort(),
    imported,
    setImported,
  }
}

export type Td1Scan = ReturnType<typeof useTd1Scan>
