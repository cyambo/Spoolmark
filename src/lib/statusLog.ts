/** One status message, as Help › Show logs… lists it. */
export interface LogEntry {
  /** Counts up, so entries keep their identity when old ones merge. */
  id: number
  /** When it was last said (ms since 1970). */
  time: number
  text: string
  /** How many times in a row it was said. */
  count: number
}

/**
 * The log with `text` added. A message said again straight away (nudging a
 * sticker repeats "Sticker moved") counts up instead of filling the log.
 */
export function appendLog(log: readonly LogEntry[], text: string, time: number): LogEntry[] {
  const last = log.at(-1)
  if (last?.text === text) return [...log.slice(0, -1), { ...last, time, count: last.count + 1 }]
  return [...log, { id: (last?.id ?? 0) + 1, time, text, count: 1 }]
}

/** The status line and everything it has said. */
export interface StatusState {
  status: string | null
  log: LogEntry[]
}

/** A new message, or null to clear the status line (the log keeps what it had). */
export function statusReducer(state: StatusState, text: string | null): StatusState {
  return { status: text, log: text ? appendLog(state.log, text, Date.now()) : state.log }
}
