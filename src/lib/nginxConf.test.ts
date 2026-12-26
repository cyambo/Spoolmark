/** Checks docker/nginx.conf, which no other test reads. */
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'

const conf = readFileSync(new URL('../../docker/nginx.conf', import.meta.url), 'utf8')
  .replace(/#.*$/gm, '')

// A `types` block replaces the inherited MIME table rather than adding to it,
// and the browser then refuses to run the app's scripts.
assert.doesNotMatch(conf, /\btypes\s*\{/)

console.log('nginxConf: ok')
