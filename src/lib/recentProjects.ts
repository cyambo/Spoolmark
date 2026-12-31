/**
 * The projects last opened or saved, for File › Open recent. A web page can't
 * keep the path of a file it opened, so this browser's IndexedDB holds a copy
 * of each one, as it was at that moment. Nothing leaves the browser.
 *
 * A database of its own, so it can't get in the way of the autosave's.
 */

export const MAX_RECENT_PROJECTS = 10

const DB_NAME = 'spoolmark_recent'
const STORE = 'projects'

export interface RecentProject {
  /** The file name, which is also the key: the same name replaces its entry. */
  name: string
  usedAt: number
  file: Blob
}

/** Newest first, and which names fall off the end of the list. */
export function sortRecent<T extends { name: string; usedAt: number }>(all: T[]): { kept: T[]; dropped: string[] } {
  const sorted = [...all].sort((a, b) => b.usedAt - a.usedAt)
  return {
    kept: sorted.slice(0, MAX_RECENT_PROJECTS),
    dropped: sorted.slice(MAX_RECENT_PROJECTS).map((p) => p.name),
  }
}

function openDb(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    if (typeof indexedDB === 'undefined') {
      reject(new Error('IndexedDB is not available'))
      return
    }
    const req = indexedDB.open(DB_NAME, 1)
    req.onupgradeneeded = () => req.result.createObjectStore(STORE, { keyPath: 'name' })
    req.onsuccess = () => resolve(req.result)
    req.onerror = () => reject(req.error ?? new Error('Could not open IndexedDB'))
  })
}

/** Run `work` in one transaction and resolve with what it read, once it is done. */
async function run<T>(mode: IDBTransactionMode, work: (store: IDBObjectStore) => () => T): Promise<T> {
  const db = await openDb()
  try {
    return await new Promise<T>((resolve, reject) => {
      const tx = db.transaction(STORE, mode)
      const result = work(tx.objectStore(STORE))
      tx.oncomplete = () => resolve(result())
      tx.onerror = () => reject(tx.error ?? new Error('Could not update the recent projects'))
      tx.onabort = () => reject(tx.error ?? new Error('Could not update the recent projects'))
    })
  } finally {
    db.close()
  }
}

const listeners = new Set<() => void>()
const changed = () => listeners.forEach((listener) => listener())

/** Call `listener` when the list changes in this tab; returns the unsubscribe. */
export function onRecentProjectsChange(listener: () => void): () => void {
  listeners.add(listener)
  return () => void listeners.delete(listener)
}

export async function readRecentProjects(): Promise<RecentProject[]> {
  return run('readonly', (s) => {
    const all = s.getAll()
    return () => sortRecent(all.result as RecentProject[]).kept
  })
}

/**
 * Put a project at the top of the list. A full or blocked browser store only
 * means it isn't listed, so failures are left quiet.
 */
export async function rememberProject(name: string, file: Blob): Promise<void> {
  try {
    await run('readwrite', (s) => {
      s.put({ name, file, usedAt: Date.now() } satisfies RecentProject)
      const all = s.getAll()
      all.onsuccess = () => {
        for (const old of sortRecent(all.result as RecentProject[]).dropped) s.delete(old)
      }
      return () => undefined
    })
    changed()
  } catch {
    // Not listed.
  }
}

export async function clearRecentProjects(): Promise<void> {
  await run('readwrite', (s) => {
    s.clear()
    return () => undefined
  })
  changed()
}
