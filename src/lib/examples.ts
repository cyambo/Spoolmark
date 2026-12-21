/**
 * The example gallery: saved projects shipped in `public/examples/`, each
 * with photos of the real print so the 3D preview can be compared with it.
 *
 * `public/examples/manifest.json` lists them:
 *
 *   { "examples": [{
 *       "id": "benchy-flag",
 *       "title": "Benchy with a flag",
 *       "description": "One image sticker, 4 filaments.",
 *       "project": "benchy-flag/benchy-flag.spoolmark",
 *       "photos": [{ "src": "benchy-flag/front.jpg", "caption": "Front" }],
 *       "printer": "Bambu Lab X1C, 0.4 mm nozzle",
 *       "credit": "Printed by …"
 *   }] }
 *
 * Paths are relative to `public/examples/`.
 */

export interface ExamplePhoto {
  src: string
  caption?: string
}

export interface Example {
  id: string
  title: string
  description?: string
  /** Path of the `.spoolmark` file, relative to the examples folder. */
  project: string
  /** Photos of the real print; an example without any opens without the photo panel. */
  photos: ExamplePhoto[]
  printer?: string
  credit?: string
}

export const EXAMPLES_DIR = 'examples/'

/** The example the welcome card's "See a demo" opens: a finished sticker on a small model. */
export const DEMO_EXAMPLE_ID = 'mug-badge'

function str(v: unknown): string | undefined {
  return typeof v === 'string' && v.trim() ? v.trim() : undefined
}

/** A relative path inside the examples folder; anything else is refused. */
function safePath(v: unknown): string | undefined {
  const p = str(v)
  if (!p) return undefined
  if (/^[a-z][a-z0-9+.-]*:/i.test(p) || p.startsWith('/') || p.startsWith('\\')) return undefined
  if (p.split(/[\\/]/).includes('..')) return undefined
  return p
}

/** Examples from manifest JSON; malformed entries are dropped, not fatal. */
export function parseExampleManifest(json: string): Example[] {
  let raw: unknown
  try {
    raw = JSON.parse(json)
  } catch {
    return []
  }
  const list = Array.isArray(raw) ? raw : (raw as { examples?: unknown } | null)?.examples
  if (!Array.isArray(list)) return []
  const out: Example[] = []
  const ids = new Set<string>()
  for (const entry of list) {
    if (!entry || typeof entry !== 'object') continue
    const e = entry as Record<string, unknown>
    const id = str(e.id)
    const title = str(e.title)
    const project = safePath(e.project)
    if (!id || !title || !project || ids.has(id)) continue
    ids.add(id)
    const photos: ExamplePhoto[] = []
    if (Array.isArray(e.photos)) {
      for (const p of e.photos) {
        const src = safePath(typeof p === 'string' ? p : (p as { src?: unknown } | null)?.src)
        if (!src) continue
        const caption = typeof p === 'object' ? str((p as { caption?: unknown }).caption) : undefined
        photos.push(caption ? { src, caption } : { src })
      }
    }
    out.push({
      id,
      title,
      project,
      photos,
      description: str(e.description),
      printer: str(e.printer),
      credit: str(e.credit),
    })
  }
  return out
}

/** URL of a file in the examples folder, under the app's base path. */
export function exampleAssetUrl(path: string, base = '/'): string {
  const b = base.endsWith('/') ? base : `${base}/`
  return `${b}${EXAMPLES_DIR}${path.split('/').map(encodeURIComponent).join('/')}`
}

/** Last path segment, used as the project's file name when it is opened. */
export function exampleFileName(path: string): string {
  return path.split('/').pop() || 'example.spoolmark'
}
