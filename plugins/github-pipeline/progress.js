// How far the jobs of a pipeline are, compared to the last time that it went well. Apart from the panel, so that
// tests/github-pipeline.test.ts can run it. All times are in seconds.

/** `running`, `waiting`, `success`, `failure` or `skipped`, of a run, a job or a step. */
function stateOf({ status, conclusion }) {
  if (status !== 'completed') return status === 'in_progress' ? 'running' : 'waiting'
  if (conclusion === 'success') return 'success'
  // Cancelled is mostly GitHub itself, because there was a newer commit. Nothing is broken then.
  return ['skipped', 'neutral', 'cancelled', 'stale'].includes(conclusion) ? 'skipped' : 'failure'
}

/** How long something took, or takes until `now`, which is in milliseconds. */
function took({ started_at: from, completed_at: to }, now) {
  if (!from) return 0
  return Math.max(0, ((to ? Date.parse(to) : now) - Date.parse(from)) / 1000)
}

/** The run to compare with: the newest of the same workflow that went well at once. A second try only has a part of it. */
const findExample = (runs, workflow) =>
  runs.find((run) => run.workflow_id === workflow && stateOf(run) === 'success' && (run.run_attempt ?? 1) === 1)

/** How long the whole run of the example took, or null without one. */
function wholeOf(example, jobs) {
  const ends = jobs.map(({ completed_at: at }) => Date.parse(at)).filter(Number.isFinite)
  return example && ends.length ? Math.max(1, (Math.max(...ends) - Date.parse(example.run_started_at)) / 1000) : null
}

/**
 * All jobs of a run, in the order of the example, each with `usual`: how long it takes there, or null when it isn't in
 * there. GitHub only names a job once the jobs that it needs are done, so until the run is over those that are still
 * missing come from the example, as waiting.
 */
function allJobs(run, jobs, example) {
  const usual = new Map(example.filter((job) => stateOf(job) === 'success').map((job) => [job.name, took(job)]))
  const order = new Map(example.map(({ name }, i) => [name, i]))
  const names = new Set(jobs.map(({ name }) => name))
  const missing = run.status === 'completed' ? [] : example.filter(({ name }) => usual.has(name) && !names.has(name))
    .map(({ name }) => ({ name, status: 'queued', conclusion: null, started_at: null, completed_at: null, steps: [] }))
  return [...jobs, ...missing]
    .toSorted((a, b) => (order.get(a.name) ?? Infinity) - (order.get(b.name) ?? Infinity) || 0)
    .map((job) => ({ ...job, usual: usual.get(job.name) ?? null }))
}

/** How wide the piece of each job is, compared to the others: how long it usually takes, or else took, or else the average. */
function widthsOf(jobs) {
  const known = jobs.map((job) => job.usual ?? (stateOf(job) === 'success' ? took(job) : null))
  const times = known.filter((time) => time !== null)
  const average = times.length ? times.reduce((sum, time) => sum + time, 0) / times.length : 1
  return known.map((time) => Math.max(1, time ?? average))
}

/** How much of its piece a job fills, from 0 to 1. One that takes longer than usual isn't done, so that stays below 1. */
function partOf(job, now) {
  const state = stateOf(job)
  if (state === 'success') return 1
  if (state !== 'running' && state !== 'failure') return 0
  // Nothing to compare with. Half full says no more than that it began.
  if (!job.usual) return state === 'failure' ? 1 : 0.5
  return Math.min(0.96, took(job, now) / job.usual)
}

const clock = (seconds) => {
  const all = Math.floor(seconds)
  const [hours, minutes, rest] = [Math.floor(all / 3600), Math.floor(all / 60) % 60, String(all % 60).padStart(2, '0')]
  return hours ? `${hours}:${String(minutes).padStart(2, '0')}:${rest}` : `${minutes}:${rest}`
}

/** The words at the end of a line. `whole` is how long such a run usually takes, or null. */
function wordsFor(run, whole, now) {
  const state = stateOf(run)
  if (state === 'success') return 'passed'
  if (state === 'failure') return 'failed'
  if (state !== 'running') return state === 'skipped' ? run.conclusion : 'waiting'
  const busy = took({ started_at: run.run_started_at }, now)
  // Later than usual: then nobody knows how long it still takes.
  if (whole === null || busy >= whole) return `${clock(busy)} so far`
  return whole - busy < 60 ? '<1 min left' : `~${Math.round((whole - busy) / 60)} min left`
}
