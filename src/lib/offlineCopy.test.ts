/** The offline copy: the file list the build writes, and how sw.js answers. */
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { runInNewContext } from 'node:vm'
import { writeOfflineFiles } from './offlineCopy'

const source = readFileSync(new URL('../../public/sw.js', import.meta.url), 'utf8')
const built = writeOfflineFiles(
  source,
  ['index.html', 'assets/app-1.js', 'examples/a b.json', 'CNAME', 'sw.js', 'og-image.png', 'assets/app-1.js.map'],
  'abc',
)
assert.match(built, /"files":\["\.\/assets\/app-1\.js","\.\/examples\/a%20b\.json","\.\/index\.html"\]/)
assert.throws(() => writeOfflineFiles('nothing here', [], 'x'))

// Run the worker against a stand-in network and cache.
const ORIGIN = 'https://spoolmark.test'
const kept = new Map<string, string>()
let online = true
const url = (r: string | { url: string }) => new URL(typeof r === 'string' ? r : r.url, `${ORIGIN}/`).href
const cache = {
  match: async (r: string | { url: string }) => {
    const body = kept.get(url(r))
    return body === undefined ? undefined : new Response(body)
  },
  put: async (r: { url: string }, response: Response) => void kept.set(url(r), await response.text()),
  addAll: async (requests: { url: string }[]) => requests.forEach((r) => kept.set(url(r), 'installed')),
}
const handlers = new Map<string, (event: unknown) => void>()
runInNewContext(built, {
  URL,
  Request: class {
    url: string
    constructor(path: string) {
      this.url = url(path)
    }
  },
  self: { location: { origin: ORIGIN }, addEventListener: (n: string, h: () => void) => handlers.set(n, h) },
  caches: { open: async () => cache, keys: async () => [], delete: async () => true },
  fetch: async () => {
    if (!online) throw new TypeError('offline')
    return new Response('fresh')
  },
})

async function get(path: string, mode = 'cors'): Promise<string | null> {
  let answer: Promise<Response> | null = null
  handlers.get('fetch')!({
    request: { method: 'GET', url: url(path), mode },
    respondWith: (r: Promise<Response>) => (answer = r),
  })
  return answer ? (await (answer as Promise<Response>)).text() : null
}

let installed: Promise<unknown> = Promise.resolve()
handlers.get('install')!({ waitUntil: (p: Promise<unknown>) => (installed = p) })
await installed

assert.equal(await get('assets/app-1.js'), 'installed') // hashed: kept copy first
assert.equal(await get('index.html'), 'fresh') // the rest: fresh first
assert.equal(await get('https://fonts.googleapis.com/css2'), null) // not ours: left alone
online = false
assert.equal(await get('index.html'), 'fresh')
assert.equal(await get('some/page', 'navigate'), 'fresh') // falls back to index.html
await assert.rejects(get('missing.json'))

console.log('offlineCopy: ok')
