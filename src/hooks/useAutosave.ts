import { useCallback, useEffect, useEffectEvent, useRef, useState } from 'react'
import { clearAutosave, readAutosave, writeAutosave } from '../lib/autosave'
import { claimAutosave, keepStorage } from '../lib/autosaveOwner'
import { parseProjectValue, serializeProject } from '../lib/projectFile'
import type { AppStore } from './useAppStore'

/** Wait after the last change before saving, so a slider drag is one write. */
const SAVE_DELAY_MS = 600

export type AutosaveState = 'restoring' | 'saved' | 'pending' | 'failed' | 'paused' | 'elsewhere'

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

/** What the autosave holds, as one string to compare. */
const fingerprint = (saved: Awaited<ReturnType<typeof readAutosave>>) =>
  saved ? `${saved.projectJson}\n${saved.model?.dataUrl ?? ''}` : ''

/**
 * Keeps the open project in this browser: restores it when Spoolmark opens,
 * saves it shortly after every change, and warns before the tab closes only
 * if the latest changes couldn't be saved.
 *
 * Only one tab writes (`autosaveOwner.ts`); the others say their changes are
 * not saved.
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
  /** Whether this tab writes the autosave; null until the browser has said. */
  const [owner, setOwner] = useState<boolean | null>(null)
  const ready = !restoring && !paused && owner === true
  const { buildProject, projectName } = store
  /** Anything a closed tab would lose: stickers, or color painted on the model. */
  const hasWork = store.stickers.length > 0 || store.paint.length > 0
  const state: AutosaveState = restoring
    ? 'restoring'
    : paused
      ? 'paused'
      : owner === false
      ? 'elsewhere'
      : last && !last.ok
      ? 'failed'
      : last?.of === buildProject
        ? 'saved'
        : 'pending'
  /** The model data URL last written, so the (large) model is only written when it changes. */
  const savedModel = useRef<string | null | undefined>(undefined)
  const failedOnce = useRef(false)
  /** The last session is still stored but couldn't be opened: an empty page mustn't erase it. */
  const restoreFailed = useRef(false)

  const restore = useEffectEvent(async (saved: Awaited<ReturnType<typeof readAutosave>> | Error) => {
    try {
      if (saved instanceof Error) throw saved
      if (!saved) return
      const project = JSON.parse(saved.projectJson) as { modelName?: string | null; stickers?: unknown[] }
      const model = saved.model && saved.model.name === project.modelName ? saved.model : null
      await store.openProject(parseProjectValue({ ...project, modelDataUrl: model?.dataUrl ?? null }))
      store.setProjectName(saved.name)
      savedModel.current = model?.dataUrl ?? null
      const n = project.stickers?.length ?? 0
      setRestored({ modelName: project.modelName ?? null, stickers: n })
      store.setStatus(
        `Restored your last session${project.modelName ? ` (${project.modelName})` : ''} · ${n} sticker${n === 1 ? '' : 's'}`,
      )
    } catch (err) {
      restoreFailed.current = true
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
    const read = readAutosave()
    claimAutosave(
      navigator.locks,
      async () => fingerprint(await readAutosave()) === fingerprint(await read),
      setOwner,
    )
    read.then(
      (saved) => void restore(saved),
      (err: unknown) => void restore(err instanceof Error ? err : new Error(String(err))),
    )
  }, [])

  const save = useEffectEvent(async () => {
    const of = store.buildProject
    const project = of()
    try {
      if (!project.modelDataUrl && !project.stickers.length && !project.fonts) {
        if (!restoreFailed.current) await clearAutosave()
        savedModel.current = null
      } else {
        const modelChanged = project.modelDataUrl !== savedModel.current
        const model = modelChanged
          ? project.modelDataUrl
            ? { name: project.modelName, dataUrl: project.modelDataUrl }
            : null
          : undefined
        await writeAutosave(serializeProject({ ...project, modelDataUrl: null }), store.projectName, model)
        savedModel.current = project.modelDataUrl
        // Replaced by this work, so clearing it is right again.
        restoreFailed.current = false
      }
      failedOnce.current = false
      setLast({ of, ok: true })
      if (project.modelDataUrl || project.stickers.length) void keepStorage(navigator.storage)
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

  // buildProject changes whenever anything saved in a project does; the name is
  // kept beside it.
  useEffect(() => {
    if (!ready) return
    const t = window.setTimeout(() => void save(), SAVE_DELAY_MS)
    return () => window.clearTimeout(t)
  }, [buildProject, projectName, ready])

  /** The project as this tab first had it while another tab was the writer. */
  const unwritten = useRef<unknown>(null)
  const elsewhere = state === 'elsewhere'
  const tellElsewhere = useEffectEvent(() => {
    store.setStatus('Spoolmark is open in another tab, so changes here are not autosaved')
  })
  useEffect(() => {
    if (elsewhere) tellElsewhere()
  }, [elsewhere])
  useEffect(() => {
    if (!elsewhere) return
    unwritten.current ??= buildProject
    // A tab that only looked has nothing to lose.
    if (unwritten.current === buildProject || !hasWork) return
    const onBeforeUnload = (e: BeforeUnloadEvent) => {
      e.preventDefault()
      e.returnValue = ''
    }
    window.addEventListener('beforeunload', onBeforeUnload)
    return () => window.removeEventListener('beforeunload', onBeforeUnload)
  }, [elsewhere, buildProject, hasWork])

  // Warn before closing only when there is work the autosave doesn't hold yet.
  const unsaved = (state === 'pending' || state === 'failed') && hasWork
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
