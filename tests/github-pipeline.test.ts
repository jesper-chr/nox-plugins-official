import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { test } from 'node:test'
import { runInNewContext } from 'node:vm'

interface Run {
  id: number
  status: string
  head_branch: string
  head_repository: { full_name: string }
  actor: { login: string }
  workflow_id: number
  name: string
  conclusion?: string | null
  run_attempt?: number
  run_started_at?: string
  updated_at?: string
  repository?: { full_name: string }
}
interface Listed { full_name: string; pushed_at: string; archived: boolean }
interface Repository { name: string; pushed: string; runs: Run[]; askedAt: number; hotUntil: number }
interface Here { name: string; branch: string | null }
interface Job {
  name: string
  status: string
  conclusion: string | null
  started_at: string | null
  completed_at: string | null
  usual?: number | null
}

// Plain scripts, as the panel loads them.
const read = (name: string) => readFileSync(join(import.meta.dirname, '../plugins/github-pipeline', name), 'utf8')
const { chooseRun, isYours, chooseLines, chooseOthers, updateRepositories, keepRuns, chooseDue, lineOf, nameOf, stateOf, findExample, wholeOf, allJobs, widthsOf, partOf, wordsFor } = runInNewContext(
  `${read('choose.js')}; ${read('progress.js')}
  ({ chooseRun, isYours, chooseLines, chooseOthers, updateRepositories, keepRuns, chooseDue, lineOf, nameOf, stateOf, findExample, wholeOf, allJobs, widthsOf, partOf, wordsFor })`,
) as {
  chooseRun: (runs: Run[], repository: Here, me: string | null, seen: number | null, isFresh?: boolean) => Run | null
  isYours: (run: Run, repository: Here, me: string | null) => boolean
  chooseLines: (runs: Run[], repository: Here, keep: string[], max: number) => Run[]
  chooseOthers: (runs: Run[], me: string | null, now: number) => Run[]
  updateRepositories: (known: Map<string, Repository>, list: Listed[], now: number) => Map<string, Repository>
  keepRuns: (one: Repository, runs: Run[], now: number) => void
  chooseDue: (repositories: Repository[], now: number) => Repository[]
  lineOf: (run: Run) => string
  nameOf: (run: Run, lines: Run[], repository: Here) => string
  stateOf: (what: { status: string; conclusion?: string | null }) => string
  findExample: (runs: Run[], workflow: number) => Run | undefined
  wholeOf: (example: Run | undefined, jobs: Job[]) => number | null
  allJobs: (run: Run, jobs: Job[], example: Job[]) => Job[]
  widthsOf: (jobs: Job[]) => number[]
  partOf: (job: Job, now: number) => number
  wordsFor: (run: Run, whole: number | null, now: number) => string
}

const here = { name: 'me/app', branch: 'main' }
const run = (id: number, branch: string, status = 'completed', by = 'other', repository = 'me/app'): Run => ({
  id, status, head_branch: branch, head_repository: { full_name: repository }, actor: { login: by }, workflow_id: 1, name: 'CI',
})

test('what runs comes first: of your branch, then what you started, then the newest', () => {
  const runs = [run(5, 'theirs', 'queued'), run(4, 'mine', 'in_progress', 'me'), run(3, 'main', 'in_progress'), run(2, 'main')]
  assert.equal(chooseRun(runs, here, 'me', null)?.id, 3)
  assert.equal(chooseRun(runs, { ...here, branch: 'elsewhere' }, 'me', null)?.id, 4)
  assert.equal(chooseRun(runs, { ...here, branch: null }, null, null)?.id, 5)
})

test('when nothing runs it stays with the one that you saw running', () => {
  const runs = [run(4, 'theirs'), run(3, 'mine'), run(2, 'main')]
  assert.equal(chooseRun(runs, here, 'me', 3)?.id, 3)
  assert.equal(chooseRun(runs, here, 'me', null)?.id, 2)
  assert.equal(chooseRun(runs, { ...here, branch: 'new' }, 'me', null)?.id, 4)
  assert.equal(chooseRun([], here, 'me', 3), null)
})

test('what somebody else runs does not hide how yours just ended', () => {
  const runs = [run(4, 'theirs', 'in_progress'), run(3, 'mine', 'completed', 'me')]
  assert.equal(chooseRun(runs, here, 'me', 3, true)?.id, 3)
  assert.equal(chooseRun(runs, here, 'me', 3, false)?.id, 4)
  assert.equal(chooseRun([run(5, 'theirs', 'queued'), run(4, 'theirs')], here, 'me', 4, true)?.id, 5)
})

test('the panel opens by itself for your pipelines, and not for a fork whose branch has the same name', () => {
  assert.ok(isYours(run(1, 'main'), here, 'me'))
  assert.ok(isYours(run(1, 'other', 'queued', 'me'), here, 'me'))
  assert.ok(!isYours(run(1, 'other'), here, 'me'))
  assert.ok(!isYours(run(1, 'main', 'queued', 'other', 'other/app'), here, 'me'))
})

// What comes out of the scripts has the arrays of another realm, which deepEqual doesn't take for ours.
const ids = (runs: Run[]) => [...runs].map(({ id }) => id)

test('each branch has one line: yours on top, and the rest in order, also when one of them is done', () => {
  const runs = [run(6, 'a', 'in_progress'), run(5, 'main'), run(4, 'b', 'queued'), run(3, 'a'), run(2, 'c'), run(1, 'main')]
  assert.deepEqual(ids(chooseLines(runs, here, [], 9)), [5, 6, 4, 2])
  assert.deepEqual(ids(chooseLines([run(6, 'a'), ...runs.slice(1)], here, [], 9)), [5, 6, 4, 2])
})

test('when there are too many lines, what runs and what is open stay', () => {
  const runs = [run(6, 'a'), run(5, 'b'), run(4, 'c'), run(3, 'd', 'in_progress'), run(2, 'e'), run(1, 'main')]
  assert.deepEqual(ids(chooseLines(runs, here, [], 3)), [1, 6, 3])
  assert.deepEqual(ids(chooseLines(runs, here, [lineOf(runs[4]!)], 3)), [1, 3, 2])
})

test('a line has the name of its branch, and more only when two would look the same', () => {
  const ci = run(3, 'main')
  const release = { ...run(2, 'main'), workflow_id: 2, name: 'Release' }
  const fork = run(1, 'main', 'completed', 'other', 'other/app')
  assert.equal(nameOf(ci, [ci, fork], here), 'main')
  assert.equal(nameOf(fork, [ci, fork], here), 'other:main')
  assert.equal(nameOf(release, [ci, release], here), 'main · Release')
})

const at = (seconds: number) => new Date(Date.UTC(2026, 0, 1) + seconds * 1000).toISOString()
const job = (name: string, from: number | null, to: number | null, conclusion = 'success'): Job => ({
  name, status: to !== null ? 'completed' : from !== null ? 'in_progress' : 'queued', conclusion: to === null ? null : conclusion,
  started_at: from === null ? null : at(from), completed_at: to === null ? null : at(to),
})
const example = [job('lint', 0, 60), job('test', 0, 180), job('deploy', 180, 240)]

test('a run shows as many jobs while it runs as when it is done, in the same order and width', () => {
  const now = allJobs(run(2, 'main', 'in_progress'), [job('test', 0, null), job('lint', 0, 50)], example)
  const done = allJobs(run(1, 'main'), example, example)
  assert.deepEqual([...now].map(({ name }) => name), ['lint', 'test', 'deploy'])
  assert.deepEqual([...now].map(stateOf), ['success', 'running', 'waiting'])
  assert.deepEqual([...widthsOf(now)], [60, 180, 60])
  assert.deepEqual([...widthsOf(done)], [60, 180, 60])
})

test('a run that is done has no jobs that are still to come', () => {
  assert.equal(allJobs(run(1, 'main'), [job('lint', 0, 9, 'failure')], example).length, 1)
})

test('without an example every job still has a width', () => {
  assert.deepEqual([...widthsOf(allJobs(run(1, 'main', 'in_progress'), [job('a', 0, 40), job('b', 0, null)], []))], [40, 40])
  assert.deepEqual([...widthsOf([job('a', null, null)])], [1])
})

test('the example is the newest that went well at once, of the same workflow', () => {
  const good = (id: number, more = {}) => ({ ...run(id, 'main'), conclusion: 'success', ...more })
  const runs = [run(5, 'main', 'in_progress'), good(4, { workflow_id: 2 }), good(3, { run_attempt: 2 }), good(2), good(1)]
  assert.equal(findExample(runs, 1)?.id, 2)
  assert.equal(findExample(runs, 3), undefined)
  assert.equal(wholeOf(good(1, { run_started_at: at(-10) }), example), 250)
  assert.equal(wholeOf(undefined, []), null)
})

test('a piece is only full when its job is done', () => {
  const now = Date.parse(at(90))
  assert.equal(partOf({ ...job('a', 0, null), usual: 180 }, now), 0.5)
  assert.equal(partOf({ ...job('a', 0, null), usual: 60 }, now), 0.96)
  assert.equal(partOf({ ...job('a', 0, 60), usual: 180 }, now), 1)
  assert.equal(partOf({ ...job('a', null, null), usual: 180 }, now), 0)
})

test('the end of a line says how it went, or how long it still takes', () => {
  const now = Date.parse(at(100))
  const busy = { ...run(1, 'main', 'in_progress'), run_started_at: at(0) }
  assert.equal(wordsFor(busy, 280, now), '~3 min left')
  assert.equal(wordsFor(busy, 130, now), '<1 min left')
  assert.equal(wordsFor(busy, 90, now), '1:40 so far')
  assert.equal(wordsFor(busy, null, now), '1:40 so far')
  assert.equal(wordsFor(run(1, 'main', 'queued'), 280, now), 'waiting')
  assert.equal(wordsFor({ ...run(1, 'main'), conclusion: 'timed_out' }, 280, now), 'failed')
  assert.equal(wordsFor({ ...run(1, 'main'), conclusion: 'cancelled' }, 280, now), 'cancelled')
})

const MINUTE = 60
/** In another repository. `from` and `to` in seconds, as in `at`. */
const away = (id: number, repository: string, by: string, from: number, to: number | null = null, branch = 'main'): Run => ({
  ...run(id, branch, to === null ? 'in_progress' : 'completed', by, repository), repository: { full_name: repository },
  run_started_at: at(from), updated_at: at(to ?? from),
})

test('of the other repositories you see what you started and what is yours, and not what somebody else runs in a shared one', () => {
  const now = Date.parse(at(60 * MINUTE))
  const runs = [away(4, 'me/site', 'bot', 3000), away(3, 'team/api', 'me', 3100), away(2, 'team/api', 'other', 3200, null, 'theirs'), away(1, 'Me/old', 'other', 3300)]
  assert.deepEqual(ids(chooseOthers(runs, 'me', now)), [1, 3, 4])
  assert.deepEqual(ids(chooseOthers(runs, null, now)), [])
})

test('in the other repositories one that ended stays for ten minutes, and one that waits for days is left out', () => {
  const runs = [away(3, 'me/a', 'me', 0, 5 * MINUTE), away(2, 'me/a', 'me', 0, 3 * MINUTE), away(1, 'me/b', 'me', 1)]
  assert.deepEqual(ids(chooseOthers(runs, 'me', Date.parse(at(14 * MINUTE)))), [1, 3])
  // The older one of the same branch doesn't come in its place.
  assert.deepEqual(ids(chooseOthers(runs, 'me', Date.parse(at(16 * MINUTE)))), [1])
  assert.deepEqual(ids(chooseOthers(runs, 'me', Date.parse(at(25 * 60 * MINUTE)))), [])
})

const listed = (name: string, pushed: number, archived = false): Listed => ({ full_name: name, pushed_at: at(pushed), archived })
const names = (repositories: Repository[]) => [...repositories].map(({ name }) => name)

test('a repository is asked for its runs after a push, and otherwise every five minutes', () => {
  const start = Date.parse(at(60 * MINUTE))
  let known = updateRepositories(new Map(), [listed('me/new', 59 * MINUTE), listed('me/Old', 0), listed('me/gone', 0, true)], start)
  const due = (now: number) => names(chooseDue([...known.values()], now))
  assert.deepEqual(due(start), ['me/new', 'me/Old'])
  for (const one of known.values()) keepRuns(one, [], start)
  assert.deepEqual(due(start + 10_000), [])
  assert.deepEqual(due(start + 20_000), ['me/new'])
  assert.deepEqual(due(start + 200_000), [])
  assert.deepEqual(due(start + 300_000), ['me/new', 'me/Old'])
  known = updateRepositories(known, [listed('me/Old', 61 * MINUTE), listed('me/new', 59 * MINUTE)], start + 65_000)
  assert.deepEqual(due(start + 200_000)[0], 'me/Old')
})

test('a repository whose pipeline runs is asked often, also when it drops off the list', () => {
  const start = Date.parse(at(60 * MINUTE))
  const known = updateRepositories(new Map(), [listed('me/a', 0), listed('me/b', 0)], start)
  keepRuns(known.get('me/a')!, [away(1, 'me/a', 'me', 60 * MINUTE)], start)
  keepRuns(known.get('me/b')!, [], start)
  const later = updateRepositories(known, [listed('me/c', 0)], start + 20_000)
  assert.deepEqual([...later.keys()], ['me/c', 'me/a'])
  assert.deepEqual(names(chooseDue([...later.values()], start + 20_000)), ['me/a', 'me/c'])
})
