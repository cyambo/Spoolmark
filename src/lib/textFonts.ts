/**
 * Fonts for text stickers: the bundled ones, fonts installed on the user's
 * system, and Google Fonts fetched on demand.
 *
 * Google Fonts are the only part of the app that reaches a third-party
 * server, and only when the user asks to load one and hasn't turned them off
 * in Preferences.
 */

import type { TextFontSource } from '../types'
import { googleFontsAllowed } from './preferences'

export type { TextFontSource }

export interface BuiltinFont {
  label: string
  /** CSS font-family list. */
  css: string
}

export const BUILTIN_TEXT_FONTS: BuiltinFont[] = [
  { label: 'Sora', css: '"Sora Variable", system-ui, sans-serif' },
]

/** Built-in fonts that were renamed, so older projects open with the replacement. */
const RENAMED_BUILTIN_FONTS: Record<string, string> = {
  'IBM Plex Sans': 'Sora',
  Fraunces: 'Sora',
  'Google Sans Flex': 'Sora',
  'Playfair Display': 'Sora',
}

/** The current label for a built-in font name saved in a project. */
export function builtinFontLabel(name: string): string {
  return RENAMED_BUILTIN_FONTS[name] ?? name
}

/** Families present on most desktops; offered as suggestions, not a promise. */
export const COMMON_SYSTEM_FONTS = [
  'Arial',
  'Arial Black',
  'Helvetica',
  'Helvetica Neue',
  'Verdana',
  'Tahoma',
  'Trebuchet MS',
  'Segoe UI',
  'Gill Sans',
  'Futura',
  'Avenir',
  'Avenir Next',
  'Georgia',
  'Times New Roman',
  'Palatino',
  'Baskerville',
  'Didot',
  'Garamond',
  'Courier New',
  'Menlo',
  'Consolas',
  'Monaco',
  'Impact',
  'Comic Sans MS',
  'Brush Script MT',
  'Copperplate',
  'Papyrus',
  'Rockwell',
  'DejaVu Sans',
  'Liberation Sans',
  'Noto Sans',
  'Ubuntu',
]

/**
 * Suggested first in the Google Fonts box, before the full list
 * (`loadGoogleFamilies`) has arrived.
 */
export const POPULAR_GOOGLE_FONTS = [
  'Roboto',
  'Open Sans',
  'Montserrat',
  'Lato',
  'Poppins',
  'Oswald',
  'Raleway',
  'Inter',
  'Nunito',
  'Playfair Display',
  'Merriweather',
  'Bebas Neue',
  'Anton',
  'Archivo Black',
  'Rubik',
  'Work Sans',
  'Josefin Sans',
  'Righteous',
  'Lobster',
  'Pacifico',
  'Dancing Script',
  'Permanent Marker',
  'Caveat',
  'Shadows Into Light',
  'Bangers',
  'Fredoka',
  'Press Start 2P',
  'Orbitron',
  'Black Ops One',
  'Special Elite',
  'Roboto Slab',
  'Roboto Mono',
  'Space Mono',
  'Abril Fatface',
  'Alfa Slab One',
  'Russo One',
]

/**
 * Every family to suggest in the Google Fonts box. The list is bundled, so
 * searching it sends nothing to Google, and only fetched when the box is used.
 * Rewritten by `scripts/update-google-fonts.ts`.
 */
export async function loadGoogleFamilies(): Promise<string[]> {
  return (await import('./googleFontFamilies.json')).default
}

/**
 * The listed spelling of a typed family name, since Google refuses
 * "bebas neue" for "Bebas Neue". A name that isn't listed (a family newer than
 * the list) is returned as typed.
 */
export function matchGoogleFamily(family: string, families: string[]): string {
  if (families.includes(family)) return family
  const lower = family.toLowerCase()
  return families.find((f) => f.toLowerCase() === lower) ?? family
}

/**
 * Families with no regular weight: css2 refuses them unless the request names
 * a style they do have.
 */
export const GOOGLE_FONT_STYLES: Record<string, string> = {
  Buda: 'wght@300',
  Molle: 'ital@1',
  Sunflower: 'wght@300;700',
  UnifrakturCook: 'wght@700',
}

/** Normalize a user-typed family name, or null if it can't be a font name. */
export function cleanFontFamily(name: string): string | null {
  const family = name.trim().replace(/\s+/g, ' ')
  if (!family || family.length > 80) return null
  // Quotes, backslashes, semicolons and braces could break out of the CSS
  // font shorthand; no real family name needs them.
  if (/["'\\;{}<>]/.test(family)) return null
  return family
}

/** CSS font-family list for a single named family, with a generic fallback. */
export function familyToCss(family: string): string {
  return `"${family}", system-ui, sans-serif`
}

/** Whether the browser can list installed fonts (Local Font Access API, Chromium). */
export function canListSystemFonts(): boolean {
  return typeof window !== 'undefined' && 'queryLocalFonts' in window
}

interface LocalFontData {
  family: string
}

/**
 * Family names of the fonts installed on this computer. The browser asks the
 * user for permission first. Throws if unsupported or denied.
 */
export async function listSystemFonts(): Promise<string[]> {
  const query = (window as unknown as { queryLocalFonts?: () => Promise<LocalFontData[]> })
    .queryLocalFonts
  if (!query) throw new Error('This browser cannot list installed fonts')
  const fonts = await query.call(window)
  return [...new Set(fonts.map((f) => f.family))].sort((a, b) => a.localeCompare(b))
}

/**
 * Whether `family` resolves to a real font here, by checking that text drawn
 * in it differs from text drawn in each generic fallback.
 */
export function isFontAvailable(family: string, weight: '400' | '700' = '400'): boolean {
  if (typeof document === 'undefined') return true
  const ctx = document.createElement('canvas').getContext('2d')
  if (!ctx) return true
  const sample = 'mmmmmmmmmmlliWW@#0123'
  return ['monospace', 'serif', 'sans-serif'].some((generic) => {
    ctx.font = `${weight} 72px ${generic}`
    const base = ctx.measureText(sample).width
    ctx.font = `${weight} 72px "${family}", ${generic}`
    return ctx.measureText(sample).width !== base
  })
}

const googleLoads = new Map<string, Promise<void>>()

function appendStylesheet(href: string): Promise<HTMLLinkElement> {
  return new Promise((resolve, reject) => {
    const link = document.createElement('link')
    link.rel = 'stylesheet'
    link.href = href
    link.dataset.textStickerFont = 'google'
    link.onload = () => resolve(link)
    link.onerror = () => {
      link.remove()
      reject(new Error('stylesheet failed'))
    }
    document.head.appendChild(link)
  })
}

/**
 * Fetch a Google Fonts family (regular and bold when it has bold) and wait
 * until the browser can draw with it. Rejects if Google has no such family.
 */
export function loadGoogleFont(name: string): Promise<void> {
  // Checked here, where the request is made, so no caller can reach Google
  // while the user has it turned off.
  if (!googleFontsAllowed()) {
    return Promise.reject(new Error('Google Fonts are turned off in Preferences (File menu)'))
  }
  const family = cleanFontFamily(name)
  if (!family) return Promise.reject(new Error('Enter a font name'))
  const cached = googleLoads.get(family)
  if (cached) return cached

  const param = encodeURIComponent(family).replace(/%20/g, '+')
  const base = `https://fonts.googleapis.com/css2?family=${param}`
  const load = (async () => {
    try {
      // css2 refuses the request if a listed weight doesn't exist, so fall
      // back to the family's default weight for single-weight fonts.
      const style = GOOGLE_FONT_STYLES[family]
      await (style
        ? appendStylesheet(`${base}:${style}&display=block`)
        : appendStylesheet(`${base}:wght@400;700&display=block`).catch(() =>
            appendStylesheet(`${base}&display=block`),
          ))
    } catch {
      throw new Error(`Google Fonts has no family named “${family}”`)
    }
    // An italic-only face is what the canvas falls back to for upright text.
    const slant = GOOGLE_FONT_STYLES[family]?.startsWith('ital') ? 'italic ' : ''
    const loaded = await Promise.all([
      document.fonts.load(`${slant}400 128px "${family}"`),
      document.fonts.load(`${slant}700 128px "${family}"`),
    ]).catch(() => [[], []] as FontFace[][])
    if (loaded.every((faces) => faces.length === 0)) {
      throw new Error(`Couldn't download “${family}” from Google Fonts`)
    }
  })()
  googleLoads.set(family, load)
  load.catch(() => googleLoads.delete(family))
  return load
}

/** File types the font upload accepts. */
export const FONT_FILE_ACCEPT = '.ttf,.otf,.woff,.woff2,font/ttf,font/otf,font/woff,font/woff2'

let uploadCount = 0

/**
 * Register a font file the user picked, entirely in the browser, and return
 * the family name to draw it with. Rejects if the file isn't a usable font.
 */
export async function loadFontFile(file: File): Promise<string> {
  const base = file.name.replace(/\.[^.]+$/, '').replace(/["'\\;{}<>]/g, '').trim() || 'Font'
  // A unique name, so two uploads (or an upload named like an installed
  // font) never shadow each other.
  const family = `${base.slice(0, 60)} (uploaded ${++uploadCount})`
  const face = new FontFace(family, await file.arrayBuffer())
  try {
    await face.load()
  } catch {
    throw new Error(`“${file.name}” isn't a font file this browser can read`)
  }
  document.fonts.add(face)
  return family
}
