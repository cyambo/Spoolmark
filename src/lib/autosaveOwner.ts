/**
 * There is one autosave per browser, so only one tab may write it, or two tabs
 * would overwrite each other's work. The tab that holds this lock writes.
 */
const LOCK_NAME = 'autosave-writer'

/** The part of `navigator.locks` used here. */
export interface Locks {
  request(
    name: string,
    options: { ifAvailable?: boolean },
    callback: (lock: unknown) => unknown,
  ): Promise<unknown>
}

/** Keeps a lock until the tab closes. */
const forever = () => new Promise<never>(() => {})

/**
 * Tells `setOwner` whether this tab writes the autosave. A tab that opens while
 * another one writes waits for it to close, then takes over only if `unchanged`
 * says the autosave is still what this tab opened with: otherwise saving here
 * would replace newer work.
 *
 * Without the Web Locks API (an old browser, or plain http) every tab writes.
 */
export function claimAutosave(
  locks: Locks | undefined,
  unchanged: () => Promise<boolean>,
  setOwner: (owns: boolean) => void,
): void {
  if (!locks) {
    setOwner(true)
    return
  }
  locks
    .request(LOCK_NAME, { ifAvailable: true }, (lock) => {
      if (lock) {
        setOwner(true)
        return forever()
      }
      setOwner(false)
      void locks.request(LOCK_NAME, {}, async () => {
        // Letting go again leaves the lock to a tab opened later.
        if (!(await unchanged().catch(() => false))) return
        setOwner(true)
        await forever()
      })
    })
    .catch(() => setOwner(true))
}

/** The part of `navigator.storage` used here. */
export interface Storage {
  persisted?(): Promise<boolean>
  persist?(): Promise<boolean>
}

/**
 * Ask the browser not to clear the autosave when it runs short of space. It may
 * say no (Firefox asks the user), and the autosave works either way.
 */
export async function keepStorage(storage: Storage | undefined): Promise<void> {
  try {
    if (!storage?.persist || (await storage.persisted?.())) return
    await storage.persist()
  } catch {
    // Nothing to do: the autosave is still written, only not protected.
  }
}
