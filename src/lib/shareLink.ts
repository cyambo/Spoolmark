import { packProject } from './projectArchive'
import type { SpoolmarkProject } from './projectFile'

/**
 * A share link carries the project itself, zipped, after the `#`: browsers
 * don't send that part to the server, so nothing is uploaded.
 */
const PREFIX = '#project='

/** Longest link made. Browsers take far more, but nothing else handles it well. */
export const MAX_LINK_CHARS = 200_000

const PUBLIC_URL = 'https://spoolmark.com/'

export interface ShareLink {
  url: string
  /** The model didn't fit: whoever opens the link is asked to open it. */
  modelLeftOut: boolean
}

function base64Url(bytes: Uint8Array): string {
  let binary = ''
  for (let i = 0; i < bytes.length; i += 0x8000) binary += String.fromCharCode(...bytes.subarray(i, i + 0x8000))
  return btoa(binary).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '')
}

/** Where a link should point: this copy of Spoolmark, or the website from the desktop app. */
export function shareBase(at: { protocol: string; origin: string; pathname: string }): string {
  return /^https?:$/.test(at.protocol) ? at.origin + at.pathname : PUBLIC_URL
}

/** The link for a project, or null when even without its model it is too long. */
export function makeShareLink(base: string, project: SpoolmarkProject, max = MAX_LINK_CHARS): ShareLink | null {
  const link = (p: SpoolmarkProject) => base + PREFIX + base64Url(packProject(p))
  // A model past the limit even when compressed well isn't worth zipping.
  if (project.modelDataUrl && project.modelDataUrl.length < max * 20) {
    const url = link(project)
    if (url.length <= max) return { url, modelLeftOut: false }
  }
  const url = link({ ...project, modelDataUrl: null })
  return url.length <= max ? { url, modelLeftOut: !!project.modelDataUrl } : null
}

/** The project bytes in an address's `#…` part; null when it holds none. */
export function sharedProjectBytes(hash: string): Uint8Array | null {
  if (!hash.startsWith(PREFIX)) return null
  const binary = atob(hash.slice(PREFIX.length).replace(/-/g, '+').replace(/_/g, '/'))
  return Uint8Array.from(binary, (c) => c.charCodeAt(0))
}
