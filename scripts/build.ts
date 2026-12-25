// Checks every plugin and makes the website that Nox downloads from: index.json, and each file under its SHA-256, so that
// an old copy of the index never goes with new files. `--since <commit>` also wants a new version for what changed.
import { execFileSync } from 'node:child_process'
import { mkdirSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { checkBlocked, checkPlugin, compareVersions, type Entry } from './check.ts'

const root = join(import.meta.dirname, '..')
const site = join(root, 'site')
const since = process.argv[2] === '--since' ? process.argv[3] : undefined
const wrong: string[] = []
const entries: Entry[] = []
const contents = new Map<string, Buffer>()

for (const id of readdirSync(join(root, 'plugins')).sort()) {
  const folder = join(root, 'plugins', id)
  const checked = checkPlugin(folder, id)
  if ('problems' in checked) {
    wrong.push(...checked.problems.map((problem) => `plugins/${id}: ${problem}`))
    continue
  }
  const { entry } = checked
  entries.push(entry)
  for (const { path, sha256 } of entry.files) contents.set(sha256, readFileSync(join(folder, path)))
  const before = since === undefined ? null : versionAt(since, id)
  if (before !== null && isChanged(since!, id) && compareVersions(entry.manifest.version as string, before) <= 0) {
    wrong.push(`plugins/${id}: its files changed, so "version" in plugin.json has to be higher than ${before}`)
  }
}

const list = checkBlocked(readFileSync(join(root, 'blocked.json'), 'utf8'))
if ('problems' in list) wrong.push(...list.problems.map((problem) => `blocked.json: ${problem}`))

if (wrong.length > 0 || 'problems' in list) {
  for (const problem of wrong) console.error(`✗ ${problem}`)
  process.exit(1)
}

rmSync(site, { recursive: true, force: true })
mkdirSync(join(site, 'files'), { recursive: true })
for (const [name, bytes] of contents) writeFileSync(join(site, 'files', name), bytes)
writeFileSync(join(site, 'index.json'), JSON.stringify({ format: 1, plugins: entries, blocked: list.blocked }))
console.log(`✓ ${entries.length} plugins, ${list.blocked.length} blocked`)

function git(...args: string[]): string {
  return execFileSync('git', args, { cwd: root, encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'] })
}

/** Null when it wasn't there yet. */
function versionAt(commit: string, id: string): string | null {
  try {
    const { version } = JSON.parse(git('show', `${commit}:plugins/${id}/plugin.json`)) as { version?: unknown }
    return typeof version === 'string' ? version : null
  } catch {
    return null
  }
}

/** Only its readme can change without a new version, because Nox doesn't download that. */
function isChanged(commit: string, id: string): boolean {
  return git('diff', '--name-only', commit, '--', `plugins/${id}`).split('\n').some((path) => path !== '' && path !== `plugins/${id}/README.md`)
}
