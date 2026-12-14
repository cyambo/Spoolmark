import { useCallback, useEffect, useState } from 'react'
import type { Filament, SlicerTarget } from '../types'
import {
  clampFilamentCount,
  clampMaxColors,
  loadFilaments,
  loadNozzle,
  loadPrinterChoice,
  loadSlicerTarget,
  MAX_FILAMENTS,
  MIN_FILAMENTS,
  resizeFilaments,
  SETTINGS_KEYS,
  type PrinterChoice,
} from '../lib/appSettings'
import { findPrinter, NO_PRINTER, type PrinterProfile } from '../lib/printerProfiles'
import { DEFAULT_CELL_MM } from '../lib/stickerProjection'
import type { CommitStickers } from './useStickerHistory'

const SLICER_STATUS: Record<SlicerTarget, string> = {
  orca: '3MF target: Orca Slicer',
  bambu: '3MF target: Bambu Studio',
  prusa: '3MF target: PrusaSlicer (solid mix slots)',
}

/**
 * The Printer and Filaments panels: slicer, printer, nozzle, the filament
 * list and which filament the object prints in. Saved between visits.
 * Changing the filaments or nozzle carries on to the stickers (Mix colors,
 * Detail) without an undo step: these settings aren't in the history.
 */
export function usePrinterSettings(commitStickers: CommitStickers, setStatus: (s: string) => void) {
  const [slicerTarget, setSlicerTargetState] = useState<SlicerTarget>(() => loadSlicerTarget())
  const [filaments, setFilaments] = useState<Filament[]>(() => loadFilaments())
  const [baseFilamentId, setBaseFilamentIdState] = useState<string | null>(() =>
    localStorage.getItem(SETTINGS_KEYS.objectFilament),
  )
  /** Nozzle (line width) the print check measures against. */
  const [nozzleMm, setNozzleMmState] = useState(() => loadNozzle())
  const [printerChoice, setPrinterChoice] = useState<PrinterChoice>(() => loadPrinterChoice())
  const printer: PrinterProfile | null = findPrinter(printerChoice[slicerTarget], slicerTarget)
  const filamentSlotCount = filaments.length
  const resolvedBaseFilamentId =
    filaments.find((f) => f.id === baseFilamentId)?.id ?? filaments[0]?.id ?? null

  useEffect(() => {
    localStorage.setItem(SETTINGS_KEYS.filaments, JSON.stringify(filaments))
  }, [filaments])
  useEffect(() => {
    localStorage.setItem(SETTINGS_KEYS.slicer, slicerTarget)
  }, [slicerTarget])
  useEffect(() => {
    localStorage.setItem(SETTINGS_KEYS.nozzle, String(nozzleMm))
  }, [nozzleMm])
  useEffect(() => {
    localStorage.setItem(SETTINGS_KEYS.printer, JSON.stringify(printerChoice))
  }, [printerChoice])
  useEffect(() => {
    if (resolvedBaseFilamentId) localStorage.setItem(SETTINGS_KEYS.objectFilament, resolvedBaseFilamentId)
  }, [resolvedBaseFilamentId])

  /** Keep every sticker's Mix colors at or above the filament count. */
  const fitMaxColors = useCallback(
    (count: number) =>
      commitStickers(
        (prev) => prev.map((s) => ({ ...s, maxColors: clampMaxColors(s.maxColors, count) })),
        { record: false },
      ),
    [commitStickers],
  )

  const setSlicerTarget = useCallback(
    (target: SlicerTarget) => {
      setSlicerTargetState(target)
      setStatus(SLICER_STATUS[target])
    },
    [setStatus],
  )

  /** Pick the printer for the current slicer target; NO_PRINTER keeps the slicer's own. */
  const setPrinterId = useCallback(
    (id: string) => {
      setPrinterChoice((prev) => ({ ...prev, [slicerTarget]: id }))
      const p = findPrinter(id, slicerTarget)
      setStatus(p ? `Printer: ${p.label}` : "Printer: keep the slicer's printer")
    },
    [slicerTarget, setStatus],
  )

  const setNozzleMm = useCallback(
    (mm: number) => {
      const old = nozzleMm
      setNozzleMmState(mm)
      // Detail follows the nozzle: stickers still at one line of the old
      // nozzle move to one line of the new one. Ones set by hand stay.
      let followed = 0
      commitStickers(
        (prev) =>
          prev.map((s) => {
            if (Math.abs((s.cellMm ?? DEFAULT_CELL_MM) - old) > 1e-6 || old === mm) return s
            followed++
            return { ...s, cellMm: mm }
          }),
        { record: false },
      )
      setStatus(
        `Nozzle ${mm} mm${followed ? ` · Detail set to ${mm} mm on ${followed} sticker${followed === 1 ? '' : 's'}` : ''}`,
      )
    },
    [nozzleMm, commitStickers, setStatus],
  )

  const setBaseFilamentId = useCallback(
    (id: string | null) => {
      setBaseFilamentIdState(id)
      if (!id) return
      const f = filaments.find((x) => x.id === id)
      setStatus(
        f ? `Object filament: ${f.name}${f.td != null ? ` · TD ${f.td}` : ''}` : 'Object filament updated',
      )
    },
    [filaments, setStatus],
  )

  const setFilamentSlotCount = useCallback(
    (count: number) => {
      const n = clampFilamentCount(count)
      setFilaments((prev) => resizeFilaments(prev, n))
      // A slider drag used to push one undo step per notch.
      fitMaxColors(n)
    },
    [fitMaxColors],
  )

  const addFilament = useCallback(
    (filament: Omit<Filament, 'id'>) => {
      const next: Filament = { ...filament, id: crypto.randomUUID() }
      setFilaments((prev) => (prev.length >= MAX_FILAMENTS ? prev : [...prev, next]))
      fitMaxColors(Math.min(MAX_FILAMENTS, filamentSlotCount + 1))
      return next
    },
    [filamentSlotCount, fitMaxColors],
  )

  const updateFilament = useCallback((id: string, patch: Partial<Filament>) => {
    setFilaments((prev) => prev.map((f) => (f.id === id ? { ...f, ...patch } : f)))
  }, [])

  const removeFilament = useCallback(
    (id: string) => {
      if (filamentSlotCount <= MIN_FILAMENTS) return
      setFilaments((prev) => (prev.length <= MIN_FILAMENTS ? prev : prev.filter((f) => f.id !== id)))
      fitMaxColors(Math.max(MIN_FILAMENTS, filamentSlotCount - 1))
      setBaseFilamentIdState((cur) => (cur === id ? null : cur))
    },
    [filamentSlotCount, fitMaxColors],
  )

  /** Take a project's printer settings as they are (no status, no sticker changes). */
  const restoreSettings = useCallback(
    (project: { slicerTarget: SlicerTarget; filaments: Filament[]; baseFilamentId: string | null }) => {
      setSlicerTargetState(project.slicerTarget)
      setFilaments(project.filaments)
      setBaseFilamentIdState(project.baseFilamentId)
    },
    [],
  )

  return {
    slicerTarget,
    setSlicerTarget,
    filaments,
    filamentSlotCount,
    setFilamentSlotCount,
    addFilament,
    updateFilament,
    removeFilament,
    baseFilamentId: resolvedBaseFilamentId,
    setBaseFilamentId,
    nozzleMm,
    setNozzleMm,
    printer,
    printerId: printer?.id ?? NO_PRINTER,
    setPrinterId,
    restoreSettings,
  }
}
