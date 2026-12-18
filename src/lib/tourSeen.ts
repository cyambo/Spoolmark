export const TOUR_SEEN_KEY = 'spoolmark.tourSeen'

/** Whether the guided tour has been finished or skipped on this browser. */
export function tourSeen(): boolean {
  try {
    return localStorage.getItem(TOUR_SEEN_KEY) === '1'
  } catch {
    return false
  }
}

export function markTourSeen() {
  try {
    localStorage.setItem(TOUR_SEEN_KEY, '1')
  } catch {
    // Storage may be unavailable (private mode); the tour shows again next visit.
  }
}
