#!/usr/bin/env node
/**
 * Run every unit test: each `*.test.ts` / `*.test.tsx` under src/ is a plain
 * tsx script that exits non-zero on failure. New test files are picked up
 * without being listed anywhere.
 *
 *   npm test                 all of them, in parallel
 *   npm test -- wrap stack   only files whose path contains "wrap" or "stack"
 */
import { spawn } from 'node:child_process'
import { readdirSync } from 'node:fs'
import { availableParallelism } from 'node:os'
import { dirname, join, relative } from 'node:path'
import { fileURLToPath } from 'node:url'

const root = join(dirname(fileURLToPath(import.meta.url)), '..')
const filters = process.argv.slice(2)

function find(dir) {
  return readdirSync(dir, { withFileTypes: true }).flatMap((entry) => {
    const path = join(dir, entry.name)
    if (entry.isDirectory()) return find(path)
    return /\.test\.tsx?$/.test(entry.name) ? [path] : []
  })
}

const files = find(join(root, 'src'))
  .map((file) => relative(root, file))
  .filter((file) => !filters.length || filters.some((f) => file.toLowerCase().includes(f.toLowerCase())))
  .sort()

if (!files.length) {
  console.error(`No test files match ${filters.join(', ')}`)
  process.exit(1)
}

const tsx = join(root, 'node_modules', '.bin', 'tsx')
const run = (file) =>
  new Promise((resolve) => {
    const started = Date.now()
    const child = spawn(tsx, [file], {
      cwd: root,
      env: { ...process.env, NODE_NO_WARNINGS: '1' },
    })
    let output = ''
    child.stdout.on('data', (d) => (output += d))
    child.stderr.on('data', (d) => (output += d))
    child.on('close', (code) => resolve({ file, code, output, ms: Date.now() - started }))
  })

const results = []
let next = 0
const workers = Array.from({ length: Math.min(files.length, availableParallelism()) }, async () => {
  while (next < files.length) {
    const result = await run(files[next++])
    results.push(result)
    console.log(`${result.code === 0 ? 'ok  ' : 'FAIL'} ${result.file} (${(result.ms / 1000).toFixed(1)}s)`)
  }
})
await Promise.all(workers)

const failed = results.filter((r) => r.code !== 0)
for (const { file, output } of failed) {
  console.error(`\n──── ${file} ────\n${output.trimEnd()}`)
}
console.log(`\n${results.length - failed.length}/${results.length} test files passed`)
process.exit(failed.length ? 1 : 0)
