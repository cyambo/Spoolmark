import { useCallback, useState, createContext } from 'react'
import type { HelpTopicId } from '../HelpDialog'
import { OPEN_SECTIONS_KEY } from '../../lib/layoutKeys'

/** Opens the help screen, at a topic if given. */
export type OpenHelp = (topic?: HelpTopicId) => void

/** Keys that change a focused range slider. */
export const SLIDER_KEYS = new Set([
  'ArrowLeft',
  'ArrowRight',
  'ArrowUp',
  'ArrowDown',
  'PageUp',
  'PageDown',
  'Home',
  'End',
])

/** Shortcut text for tooltips: ⌘ on Apple devices, Ctrl elsewhere. */
export const MOD_KEY =
  typeof navigator !== 'undefined' && /Mac|iPhone|iPad/.test(navigator.platform) ? '⌘' : 'Ctrl'

const OPEN_KEY = OPEN_SECTIONS_KEY

function loadOpen(): Record<string, boolean> {
  try {
    const raw = JSON.parse(localStorage.getItem(OPEN_KEY) ?? 'null')
    return raw && typeof raw === 'object' ? (raw as Record<string, boolean>) : {}
  } catch {
    return {}
  }
}

/** Open / closed state of a section or "More", remembered on this browser. */
export function useRememberedOpen(id: string, defaultOpen: boolean): [boolean, (open: boolean) => void] {
  const [open, setOpenState] = useState(() => loadOpen()[id] ?? defaultOpen)
  const setOpen = useCallback(
    (next: boolean) => {
      setOpenState(next)
      try {
        localStorage.setItem(OPEN_KEY, JSON.stringify({ ...loadOpen(), [id]: next }))
      } catch {
        // Storage may be unavailable (private mode); it just won't be remembered.
      }
    },
    [id],
  )
  return [open, setOpen]
}

/**
 * Text being typed into a numeric field, tied to the value it produced. If
 * the value changes from elsewhere while the field has focus (undo, a project
 * filling in TD), the draft no longer matches and the field shows the value.
 */
export function useNumericDraft<T>(value: T) {
  const [draft, setDraft] = useState<{ text: string; value: T } | null>(null)
  return {
    text: (current: string) => (draft && Object.is(draft.value, value) ? draft.text : current),
    set: (text: string, producedValue: T) => setDraft({ text, value: producedValue }),
    clear: () => setDraft(null),
    pending: draft && Object.is(draft.value, value) ? draft.text : null,
  }
}


/** True where space is tight: slider notes move into tooltips. */
export const CompactNotes = createContext(false)
