/**
 * The open project, kept in this browser's IndexedDB so a closed tab or a
 * reload doesn't lose it. Nothing leaves the browser.
 *
 * Two records: the project without its model (small, written on every change)
 * and the model file (large, written only when the model changes). The name the
 * project was saved under is a third: it isn't part of the project file.
 */

const DB_NAME = 'spoolmark'
const STORE = 'autosave'
const PROJECT_KEY = 'project'
const MODEL_KEY = 'model'
const NAME_KEY = 'name'

export interface AutosavedModel {
  name: string | null
  dataUrl: string
}

function openDb(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    if (typeof indexedDB === 'undefined') {
      reject(new Error('IndexedDB is not available'))
      return
    }
    const req = indexedDB.open(DB_NAME, 1)
    req.onupgradeneeded = () => {
      if (!req.result.objectStoreNames.contains(STORE)) req.result.createObjectStore(STORE)
    }
    req.onsuccess = () => resolve(req.result)
    req.onerror = () => reject(req.error ?? new Error('Could not open IndexedDB'))
  })
}

async function run<T>(
  mode: IDBTransactionMode,
  work: (store: IDBObjectStore) => IDBRequest<T> | void,
): Promise<T | undefined> {
  const db = await openDb()
  try {
    return await new Promise<T | undefined>((resolve, reject) => {
      const tx = db.transaction(STORE, mode)
      const req = work(tx.objectStore(STORE))
      tx.oncomplete = () => resolve(req ? req.result : undefined)
      tx.onerror = () => reject(tx.error ?? new Error('Autosave failed'))
      tx.onabort = () => reject(tx.error ?? new Error('Autosave was aborted'))
    })
  } finally {
    db.close()
  }
}

/** Save the project JSON (without the model), its name and, when given, the model. */
export async function writeAutosave(
  projectJson: string,
  name: string | null,
  model?: AutosavedModel | null,
): Promise<void> {
  await run('readwrite', (s) => {
    s.put(projectJson, PROJECT_KEY)
    if (name) s.put(name, NAME_KEY)
    else s.delete(NAME_KEY)
    if (model) s.put(model, MODEL_KEY)
    else if (model === null) s.delete(MODEL_KEY)
  })
}

/** The saved project JSON, name and model, or null when nothing is saved. */
export async function readAutosave(): Promise<{
  projectJson: string
  name: string | null
  model: AutosavedModel | null
} | null> {
  const db = await openDb()
  try {
    return await new Promise((resolve, reject) => {
      const tx = db.transaction(STORE, 'readonly')
      const s = tx.objectStore(STORE)
      const project = s.get(PROJECT_KEY)
      const model = s.get(MODEL_KEY)
      const name = s.get(NAME_KEY)
      tx.oncomplete = () => {
        const projectJson = project.result
        if (typeof projectJson !== 'string') {
          resolve(null)
          return
        }
        const m = model.result as AutosavedModel | undefined
        resolve({
          projectJson,
          name: typeof name.result === 'string' ? name.result : null,
          model: m && typeof m.dataUrl === 'string' ? m : null,
        })
      }
      tx.onerror = () => reject(tx.error ?? new Error('Could not read the autosave'))
    })
  } finally {
    db.close()
  }
}

export async function clearAutosave(): Promise<void> {
  await run('readwrite', (s) => {
    s.delete(PROJECT_KEY)
    s.delete(MODEL_KEY)
    s.delete(NAME_KEY)
  })
}
