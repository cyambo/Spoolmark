#!/usr/bin/env node
/**
 * Finds work left behind on branches: commits that never reached main
 * because their pull request had already merged (or closed), or because no
 * pull request was ever opened.
 *
 *   node scripts/check-stranded-branches.mjs            # print the report
 *   node scripts/check-stranded-branches.mjs --issue    # also open / update / close the issue
 *   node scripts/check-stranded-branches.mjs --json     # every flagged commit, as JSON
 *
 * In GitHub Actions it calls the API with GITHUB_TOKEN; elsewhere it goes
 * through the `gh` CLI. Branches listed in .github/stranded-branches-ignore
 * (one name per line, a trailing * matches a prefix, # starts a comment)
 * are skipped.
 *
 * A branch is reported when:
 * - its pull request merged, and it has commits made after the merge
 *   (squash merges leave every branch commit "ahead" of main, so only
 *   commits newer than the merge count);
 * - its pull request was closed without merging, and it is ahead of main;
 * - it never had a pull request, is ahead of main, and has had no commit
 *   for NO_PR_DAYS days (newer ones are probably work in progress).
 * A branch with an open pull request is never reported.
 */
import { execFileSync } from 'node:child_process'
import fs from 'node:fs'

const NO_PR_DAYS = 3
const ISSUE_TITLE = 'Work stranded on branches'
const ISSUE_LABEL = 'stranded-branches'
const IGNORE_FILE = '.github/stranded-branches-ignore'

const repo =
  process.env.GITHUB_REPOSITORY ??
  execFileSync('git', ['remote', 'get-url', 'origin'], { encoding: 'utf8' })
    .trim()
    .replace(/\.git$/, '')
    .match(/github\.com[/:]([^/]+\/[^/]+)$/)?.[1]
if (!repo) throw new Error('Set GITHUB_REPOSITORY (owner/name): the origin remote is not on github.com')
const [owner] = repo.split('/')
const token = process.env.GITHUB_TOKEN

async function api(path, { method = 'GET', body } = {}) {
  if (token) {
    const res = await fetch(`https://api.github.com/${path}`, {
      method,
      headers: {
        authorization: `Bearer ${token}`,
        accept: 'application/vnd.github+json',
        'x-github-api-version': '2022-11-28',
        ...(body ? { 'content-type': 'application/json' } : {}),
      },
      body: body ? JSON.stringify(body) : undefined,
    })
    if (res.status === 404) return null
    if (!res.ok) throw new Error(`${method} ${path}: ${res.status} ${await res.text()}`)
    return res.status === 204 ? null : res.json()
  }
  const args = ['api', '-X', method, path]
  if (body) args.push('--input', '-')
  try {
    const out = execFileSync('gh', args, { encoding: 'utf8', input: body ? JSON.stringify(body) : undefined, maxBuffer: 64 << 20 })
    return out.trim() ? JSON.parse(out) : null
  } catch (err) {
    if (String(err.stdout ?? '').includes('"status":"404"') || String(err.stderr ?? '').includes('404')) return null
    throw err
  }
}

/** Every page of a list endpoint (per_page=100&page=N; --paginate can stop early). */
async function all(path) {
  const out = []
  for (let page = 1; ; page++) {
    const sep = path.includes('?') ? '&' : '?'
    const items = (await api(`${path}${sep}per_page=100&page=${page}`)) ?? []
    out.push(...items)
    if (items.length < 100) return out
  }
}

function ignoreRules() {
  if (!fs.existsSync(IGNORE_FILE)) return []
  return fs
    .readFileSync(IGNORE_FILE, 'utf8')
    .split('\n')
    .map((l) => l.replace(/#.*/, '').trim())
    .filter(Boolean)
}
const ignored = (name, rules) => rules.some((r) => (r.endsWith('*') ? name.startsWith(r.slice(0, -1)) : name === r))

const days = (iso) => (Date.now() - Date.parse(iso)) / 86_400_000
const short = (sha) => sha.slice(0, 7)
const firstLine = (msg) => msg.split('\n')[0]

async function findStranded() {
  const info = await api(`repos/${repo}`)
  const main = info.default_branch
  const rules = ignoreRules()
  const branches = (await all(`repos/${repo}/branches`)).map((b) => b.name).filter((n) => n !== main)
  const found = []
  for (const name of branches) {
    if (ignored(name, rules)) continue
    const cmp = await api(`repos/${repo}/compare/${encodeURIComponent(main)}...${encodeURIComponent(name)}`)
    if (!cmp || cmp.ahead_by === 0) continue
    const prs = await all(`repos/${repo}/pulls?state=all&head=${encodeURIComponent(`${owner}:${name}`)}`)
    if (prs.some((p) => p.state === 'open')) continue
    const commits = cmp.commits // oldest first, up to 250
    const last = commits.at(-1)
    const lastDate = last?.commit.committer.date ?? last?.commit.author.date
    const merged = prs.filter((p) => p.merged_at).sort((a, b) => Date.parse(b.merged_at) - Date.parse(a.merged_at))[0]
    if (merged) {
      const after = commits.filter((c) => Date.parse(c.commit.committer.date) > Date.parse(merged.merged_at))
      if (after.length) found.push({ name, kind: 'after-merge', pr: merged, commits: after })
    } else if (prs.length) {
      found.push({ name, kind: 'closed', pr: prs[0], commits })
    } else if (lastDate && days(lastDate) >= NO_PR_DAYS) {
      found.push({ name, kind: 'no-pr', commits, lastDate })
    }
  }
  return { main, found }
}

function report({ main, found }) {
  const link = (name) => `[\`${name}\`](https://github.com/${repo}/compare/${main}...${encodeURIComponent(name)})`
  const list = (commits) =>
    commits
      .slice(-5)
      .reverse()
      .map((c) => `  - ${short(c.sha)} ${firstLine(c.commit.message)}`)
      .join('\n') + (commits.length > 5 ? `\n  - …and ${commits.length - 5} older` : '')
  const section = (title, items, line) =>
    items.length ? `### ${title}\n\n${items.map((f) => `${line(f)}\n${list(f.commits)}`).join('\n')}\n` : ''
  const after = found.filter((f) => f.kind === 'after-merge')
  const closed = found.filter((f) => f.kind === 'closed')
  const noPr = found.filter((f) => f.kind === 'no-pr')
  return [
    `Commits on these branches are not on \`${main}\` and no open pull request carries them. Bring them over in a new pull request, delete the branch, or list it in \`${IGNORE_FILE}\` to stop this check reporting it.\n`,
    section('Pushed after the pull request merged', after, (f) => `- ${link(f.name)}: ${f.commits.length} commit(s) after #${f.pr.number} merged`),
    section('Pull request closed without merging', closed, (f) => `- ${link(f.name)}: #${f.pr.number} closed, ${f.commits.length} commit(s) ahead`),
    section(`No pull request (quiet for ${NO_PR_DAYS}+ days)`, noPr, (f) => `- ${link(f.name)}: ${f.commits.length} commit(s) ahead, last on ${f.lastDate.slice(0, 10)}`),
    '_Found by the weekly stranded-branches check (`scripts/check-stranded-branches.mjs`)._',
  ]
    .filter(Boolean)
    .join('\n')
}

async function syncIssue(result, body) {
  const open = (await all(`repos/${repo}/issues?state=open&labels=${ISSUE_LABEL}`)).filter((i) => !i.pull_request)
  const current = open[0]
  if (result.found.length === 0) {
    if (current) {
      await api(`repos/${repo}/issues/${current.number}/comments`, { method: 'POST', body: { body: 'Nothing stranded any more: closing.' } })
      await api(`repos/${repo}/issues/${current.number}`, { method: 'PATCH', body: { state: 'closed' } })
      console.log(`Closed #${current.number}`)
    }
    return
  }
  if (current) {
    await api(`repos/${repo}/issues/${current.number}`, { method: 'PATCH', body: { body } })
    console.log(`Updated #${current.number}`)
  } else {
    const issue = await api(`repos/${repo}/issues`, { method: 'POST', body: { title: ISSUE_TITLE, body, labels: [ISSUE_LABEL] } })
    console.log(`Opened #${issue.number}`)
  }
}

const result = await findStranded()
const body = report(result)
if (process.argv.includes('--json')) {
  const json = result.found.map((f) => ({
    branch: f.name,
    kind: f.kind,
    pr: f.pr?.number ?? null,
    commits: f.commits.map((c) => ({ sha: c.sha, date: c.commit.committer.date, subject: firstLine(c.commit.message) })),
  }))
  console.log(JSON.stringify(json, null, 2))
} else {
  console.log(result.found.length ? body : `Nothing stranded: every branch ahead of ${result.main} has an open pull request.`)
}
if (process.argv.includes('--issue')) await syncIssue(result, body)
