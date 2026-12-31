import { useEffect, useState } from 'react'
import { onRecentProjectsChange, readRecentProjects, type RecentProject } from '../lib/recentProjects'

/** The recent projects, newest first. Read again on focus, as another tab may have added one. */
export function useRecentProjects(): RecentProject[] {
  const [recent, setRecent] = useState<RecentProject[]>([])
  useEffect(() => {
    let live = true
    const read = () =>
      void readRecentProjects().then(
        (list) => live && setRecent(list),
        // No IndexedDB: the menu says there are none.
        () => undefined,
      )
    read()
    const unsubscribe = onRecentProjectsChange(read)
    window.addEventListener('focus', read)
    return () => {
      live = false
      unsubscribe()
      window.removeEventListener('focus', read)
    }
  }, [])
  return recent
}
