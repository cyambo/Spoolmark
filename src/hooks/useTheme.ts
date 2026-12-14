import { useCallback, useEffect, useState, useSyncExternalStore } from 'react'

/** What the user picked: follow the browser/OS setting, or force one. */
export type ThemePreference = 'system' | 'light' | 'dark'
export type ResolvedTheme = 'light' | 'dark'

export const THEME_KEY = 'spoolmark.theme'
const DARK_QUERY = '(prefers-color-scheme: dark)'

function readPreference(): ThemePreference {
  try {
    const v = localStorage.getItem(THEME_KEY)
    if (v === 'light' || v === 'dark' || v === 'system') return v
  } catch {
    // Storage blocked: fall back to the system setting.
  }
  return 'system'
}

function subscribeSystem(onChange: () => void): () => void {
  const mq = window.matchMedia?.(DARK_QUERY)
  if (!mq) return () => {}
  mq.addEventListener('change', onChange)
  return () => mq.removeEventListener('change', onChange)
}

function systemIsDark(): boolean {
  return window.matchMedia?.(DARK_QUERY).matches ?? false
}

/**
 * Light / dark theme. Defaults to the browser's prefers-color-scheme and keeps
 * following it live; a stored "light" or "dark" overrides it. The resolved
 * theme is written to <html data-theme>, which App.css keys its palette on.
 */
export function useTheme() {
  const [preference, setPreferenceState] = useState<ThemePreference>(readPreference)
  const systemDark = useSyncExternalStore(subscribeSystem, systemIsDark, () => false)
  const theme: ResolvedTheme =
    preference === 'system' ? (systemDark ? 'dark' : 'light') : preference

  useEffect(() => {
    document.documentElement.dataset.theme = theme
  }, [theme])

  const setPreference = useCallback((next: ThemePreference) => {
    setPreferenceState(next)
    try {
      if (next === 'system') localStorage.removeItem(THEME_KEY)
      else localStorage.setItem(THEME_KEY, next)
    } catch {
      // Storage blocked: the choice lasts for this visit only.
    }
  }, [])

  return { preference, theme, setPreference }
}
