import { useCallback, useEffect, useEffectEvent, useRef, useState } from 'react'
import { clearAutosave, readAutosave, writeAutosave } from '../lib/autosave'
import { serializeProject } from '../lib/projectFile'
import type { AppStore } from './useAppStore'

/** Wait after the last change before saving, so a slider drag is one write. */
const SAVE_DELAY_MS = 600

export type AutosaveState = 'restoring' | 'saved' | 'pending' | 'failed' | 'paused'

/** What was reopened from the last session, for the welcome-back banner. */
export interface RestoredSession {
  modelName: string | null
  stickers: number
}

export interface Autosave {
  state: AutosaveState
  /** The session just reopened, until the banner is answered; else null. */
  restored: RestoredSession | null
  dismissRestored: () => void
}

/** Only one restore per page load (React runs mount effects twice in development). */
let restoreStarted = false

/**
 * Keeps the open project in this browser: restores it when Spoolmark opens,
 * saves it shortly after every change, and warns before the tab closes only
 * if the latest changes couldn't be saved.
 *
 * `paused` (an example is open): nothing is written, so the saved session
 * stays the user's own work rather than the example.
 */
export function useAutosave(store: AppStore, paused = false): Autosave {
  const [restored, setRestored] = useState<RestoredSession | null>(null)
  const dismissRestored = useCallback(() => setRestored(null), [])
  const [restoring, setRestoring] = useState(true)
  /** The last save: which project state it was for (buildProject is new for each), and whether it worked. */
  const [last, setLast] = useState<{ of: unknown; ok: boolean } | null>(null)
  const ready = !restoring && !paused
  const { buildProject } = store
  const state: AutosaveState = restoring
    ? 'restoring'
    : paused
      ? 'paused'
      : last && !last.ok
      ? 'failed'
      : last?.of === buildProject
        ? 'saved'
        : 'pending'
  /** The model data URL last written, so the (large) model is only written when it changes. */
  const savedModel = useRef<string | null | undefined>(undefined)
  const failedOnce = useRef(false)

  const restore = useEffectEvent(async (saved: Awaited<ReturnType<typeof readAutosave>> | Error) => {
    try {
      if (saved instanceof Error) throw saved
      if (!saved) return
      const project = JSON.parse(saved.projectJson) as { modelName?: string | null; stickers?: unknown[] }
      const model = saved.model && saved.model.name === project.modelName ? saved.model : null
      const json = JSON.stringify({ ...project, modelDataUrl: model?.dataUrl ?? null })
      await store.loadProject(new File([json], 'autosave.spoolmark.json'))
      savedModel.current = model?.dataUrl ?? null
      const n = project.stickers?.length ?? 0
      setRestored({ modelName: project.modelName ?? null, stickers: n })
      store.setStatus(
        `Restored your last session${project.modelName ? ` (${project.modelName})` : ''} · ${n} sticker${n === 1 ? '' : 's'}`,
      )
    } catch (err) {
      store.setStatus(
        `Couldn't restore your last session: ${err instanceof Error ? err.message : String(err)}`,
      )
    } finally {
      setRestoring(false)
    }
  })

  useEffect(() => {
    // A second mount in development: the first one's restore is still running.
    if (restoreStarted) return
    restoreStarted = true
    readAutosave().then(
      (saved) => void restore(saved),
      (err: unknown) => void restore(err instanceof Error ? err : new Error(String(err))),
    )
  }, [])

  const save = useEffectEvent(async () => {
    const of = store.buildProject
    const project = of()
    try {
      if (!project.modelDataUrl && !project.stickers.length) {
        await clearAutosave()
        savedModel.current = null
      } else {
        const modelChanged = project.modelDataUrl !== savedModel.current
        const model = modelChanged
          ? project.modelDataUrl
            ? { name: project.modelName, dataUrl: project.modelDataUrl }
            : null
          : undefined
        await writeAutosave(serializeProject({ ...project, modelDataUrl: null }), model)
        savedModel.current = project.modelDataUrl
      }
      failedOnce.current = false
      setLast({ of, ok: true })
    } catch (err) {
      setLast({ of, ok: false })
      if (!failedOnce.current) {
        failedOnce.current = true
        store.setStatus(
          `Autosave failed (${err instanceof Error ? err.message : String(err)}) — use Save project before closing the tab`,
        )
      }
    }
  })

  // buildProject changes whenever anything saved in a project does.
  useEffect(() => {
    if (!ready) return
    const t = window.setTimeout(() => void save(), SAVE_DELAY_MS)
    return () => window.clearTimeout(t)
  }, [buildProject, ready])

  // Warn before closing only when there is work the autosave doesn't hold yet.
  const unsaved = (state === 'pending' || state === 'failed') && store.stickers.length > 0
  useEffect(() => {
    if (!unsaved) return
    const onBeforeUnload = (e: BeforeUnloadEvent) => {
      e.preventDefault()
      e.returnValue = ''
    }
    window.addEventListener('beforeunload', onBeforeUnload)
    return () => window.removeEventListener('beforeunload', onBeforeUnload)
  }, [unsaved])

  return { state, restored, dismissRestored }
}
