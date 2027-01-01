// Which pipelines the panel shows. Apart from the panel, so that tests/github-pipeline.test.ts can run it.

/** Whether it runs for the branch that the user is in. A fork can have a branch with the same name. */
const isHere = (run, { name, branch }) =>
  branch !== null && run.head_branch === branch && run.head_repository?.full_name?.toLowerCase() === name.toLowerCase()

/** Whether the user started it, by pushing or by hand. */
const isMine = (run, me) => me !== null && (run.triggering_actor ?? run.actor)?.login === me

/**
 * Of what runs: that of your own branch, or else one that you started, or else the newest. When nothing runs: the one that
 * you saw last, so that you see how it ended, or else the last of your branch, or else the newest. `runs` has the newest
 * first, `me` is the name of the user on GitHub, and `seen` the id of the run that was last seen running. With `isFresh`
 * that one ended only just now, and if it is yours it goes before what somebody else runs.
 */
function chooseRun(runs, repository, me, seen, isFresh) {
  const running = runs.filter(({ status }) => status !== 'completed')
  return running.find((run) => isHere(run, repository)) ?? running.find((run) => isMine(run, me))
    ?? (isFresh ? runs.find((run) => run.id === seen && isYours(run, repository, me)) : undefined) ?? running[0]
    ?? runs.find(({ id }) => id === seen) ?? runs.find((run) => isHere(run, repository)) ?? runs[0] ?? null
}

/** The panel opens by itself only for these: in a busy repository somebody else's pipeline always runs. */
const isYours = (run, repository, me) => isHere(run, repository) || isMine(run, me)

/** What makes a line in the panel. A branch has one for each workflow, and a fork can have a branch with the same name. */
const lineOf = (run) => `${run.head_repository?.full_name}:${run.head_branch}:${run.workflow_id}`

/**
 * The newest run of each line, `max` at most: of your own branch, of the lines in `keep`, what runs, and then the newest.
 * Those of your own branch come first and the rest stays in the order of `runs`, so that a line keeps its place when it
 * is done.
 */
function chooseLines(runs, repository, keep, max) {
  const newest = runs.filter((run, i) => runs.findIndex((other) => lineOf(other) === lineOf(run)) === i)
  const rank = (run) => (isHere(run, repository) ? 0 : keep.includes(lineOf(run)) ? 1 : run.status !== 'completed' ? 2 : 3)
  const kept = newest.toSorted((a, b) => rank(a) - rank(b)).slice(0, max)
  return newest.filter((run) => kept.includes(run)).toSorted((a, b) => isHere(b, repository) - isHere(a, repository))
}

/** What a line is called: the branch, with its owner for a fork, and the workflow when the branch has more of them. */
function nameOf(run, lines, { name }) {
  const from = run.head_repository?.full_name
  const branch = run.head_branch ?? run.event
  const owner = from && from.toLowerCase() !== name.toLowerCase() ? `${from.split('/')[0]}:` : ''
  const hasMore = lines.some((other) => other !== run && other.head_branch === run.head_branch && other.head_repository?.full_name === from)
  return `${owner}${branch}${hasMore ? ` · ${run.name}` : ''}`
}

/** The repository that the run is in, as `owner/name`. Its branch can be in another one: a fork. */
const repositoryOf = (run) => run.repository.full_name

/** How long one that ended stays among the other repositories, so that you see how it went. Milliseconds. */
const RECENT_MS = 10 * 60_000
/** One that is older than this runs no more: it waits for a person, or for a machine that never comes. Milliseconds. */
const STALE_MS = 24 * 60 * 60_000

/**
 * What to show of the repositories that the user isn't in: the newest run of each line, while it runs and shortly after. Only
 * what the user started and what runs in a repository of their own: in one that is shared, somebody else's pipeline always
 * runs. The last one that started is first. `now` is in milliseconds.
 */
function chooseOthers(runs, me, now) {
  const isOwn = (run) => me !== null && repositoryOf(run).split('/')[0].toLowerCase() === me.toLowerCase()
  const isNow = (run) => (run.status === 'completed' ? now - Date.parse(run.updated_at) < RECENT_MS : now - Date.parse(run.run_started_at) < STALE_MS)
  const mine = runs.filter((run) => isMine(run, me) || isOwn(run))
  return mine.filter((run, i) => mine.findIndex((other) => lineOf(other) === lineOf(run)) === i).filter(isNow)
    .toSorted((a, b) => Date.parse(b.run_started_at) - Date.parse(a.run_started_at))
}

/** How often to ask a repository for its runs while something can be going on there, and how long after a push that is. Milliseconds. */
const HOT_MS = 18_000
const HOT_FOR_MS = 90_000
/** The same for the rest. That finds what started without a push: by hand, or by the clock. */
const COLD_MS = 5 * 60_000

/**
 * The repositories to look in, by their name in small letters. `list` is the answer of GitHub, which says of each when somebody
 * pushed to it last. So one request for that list tells where a pipeline may have started.
 */
function updateRepositories(known, list, now) {
  const isBusy = ({ runs }) => runs.some(({ status }) => status !== 'completed')
  const listed = list.filter(({ archived }) => !archived).map(({ full_name: name, pushed_at: pushed }) => {
    const last = known.get(name.toLowerCase())
    if (last?.pushed === pushed) return last
    const isNew = last !== undefined || now - Date.parse(pushed) < RECENT_MS
    return { name, pushed, runs: last?.runs ?? [], askedAt: 0, hotUntil: isNew ? now + HOT_FOR_MS : 0 }
  })
  // One can drop off the list while its pipeline still runs.
  const names = new Set(listed.map(({ name }) => name))
  return new Map([...listed, ...[...known.values()].filter((one) => isBusy(one) && !names.has(one.name))].map((one) => [one.name.toLowerCase(), one]))
}

/** Keeps what GitHub answered. What runs can be followed by another one without a push, so it stays hot for a while. */
function keepRuns(one, runs, now) {
  one.runs = runs
  one.askedAt = now
  if (runs.some((run) => run.status !== 'completed' && now - Date.parse(run.run_started_at) < STALE_MS)) one.hotUntil = now + HOT_FOR_MS
}

const isHot = ({ hotUntil }, now) => now < hotUntil

/** Those to ask for their runs now, the most urgent first. */
const chooseDue = (repositories, now) => repositories.filter((one) => now - one.askedAt >= (isHot(one, now) ? HOT_MS : COLD_MS))
  .toSorted((a, b) => isHot(b, now) - isHot(a, now) || Date.parse(b.pushed) - Date.parse(a.pushed))
