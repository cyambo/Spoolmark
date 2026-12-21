import { useCallback, useEffect, useRef, useState } from 'react'
import type { Filament, SlicerTarget } from '../types'
import type { AppStore } from './useAppStore'
import {
  DEMO_EXAMPLE_ID,
  exampleAssetUrl,
  exampleFileName,
  parseExampleManifest,
  type Example,
} from '../lib/examples'

interface SavedSetup {
  filaments: Filament[]
  baseFilamentId: string | null
  slicerTarget: SlicerTarget
}

interface Session {
  example: Example
  /** The user's filament setup from before the example replaced it. */
  saved: SavedSetup
  /** Model URL the example opened with. */
  modelUrl: string | null
}

/**
 * The open example: loads its project, keeps the user's filaments aside while
 * it is open and gives them back when it closes. Opening another model or
 * project ends it.
 */
export function useExampleSession(store: AppStore) {
  const [session, setSession] = useState<Session | null>(null)
  const active = session !== null && store.modelUrl === session.modelUrl ? session : null
  const prevFilaments = useRef(store.filaments)
  const ended = useRef<Session | null>(null)

  const open = useCallback(
    async (example: Example) => {
      const res = await fetch(exampleAssetUrl(example.project, import.meta.env.BASE_URL))
      if (!res.ok) throw new Error(`Could not download ${example.title} (${res.status})`)
      const bytes = await res.arrayBuffer()
      // Switching between examples keeps the setup from before the first one.
      const saved: SavedSetup = active?.saved ?? {
        filaments: store.filaments,
        baseFilamentId: store.baseFilamentId,
        slicerTarget: store.slicerTarget,
      }
      const file = new File([bytes], exampleFileName(example.project))
      const modelUrl = await store.loadProject(file)
      setSession({ example, saved, modelUrl })
    },
    [store, active],
  )

  /** Opens the bundled demo (see DEMO_EXAMPLE_ID); rejects with a message when it can't. */
  const openDemo = useCallback(async () => {
    const res = await fetch(exampleAssetUrl('manifest.json', import.meta.env.BASE_URL))
    if (!res.ok) throw new Error(`Could not download the demo (${res.status})`)
    const demo = parseExampleManifest(await res.text()).find((e) => e.id === DEMO_EXAMPLE_ID)
    if (!demo) throw new Error('The demo is missing')
    await open(demo)
  }, [open])

  const close = useCallback(() => {
    if (!active) return
    store.restoreFilamentSetup(active.saved)
    store.setStatus('Closed the example · your filaments are back')
    setSession(null)
  }, [active, store])

  // Another model or project replaced the example. A plain model upload leaves
  // the example's filaments in place, so the user's come back; a project
  // brings its own filaments, which stay.
  useEffect(() => {
    if (session && !active && ended.current !== session) {
      ended.current = session
      if (store.filaments === prevFilaments.current) store.restoreFilamentSetup(session.saved)
    }
    prevFilaments.current = store.filaments
  })

  return { example: active?.example ?? null, open, openDemo, close }
}
