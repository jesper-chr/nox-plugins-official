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
