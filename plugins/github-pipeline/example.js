// Pretend pipelines for Settings, with answers as GitHub gives them. They really go on while you look.
const START = Date.now()
const iso = (ms) => new Date(ms).toISOString()

/** The jobs of a run: the name, when it starts and how long it takes. In seconds after the start of the run. */
const PLAN = [
  ['Lint and types', 4, 48],
  ['Unit tests (ubuntu, node 24)', 4, 70],
  ['Unit tests (ubuntu, node 22)', 4, 81],
  ['Unit tests (windows, node 24)', 4, 171],
  ['Build', 55, 55],
  ['Browser tests', 112, 124],
  ['Deploy preview', 245, 34],
]
const WHOLE = 279
/** Which job of a failed run breaks, and after how long. The last one is skipped then. */
const BREAKS = 3
const BREAKS_AFTER = 129

/** `ago` is how many seconds ago it started. */
const run = (id, branch, pull, title, who, [status, conclusion, ago], owner = 'me', repository = 'me/app') => ({
  id, name: 'CI', workflow_id: 7, head_branch: branch, display_title: title, status, conclusion, run_attempt: 1,
  run_started_at: iso(START - ago * 1000), updated_at: iso(START - Math.max(0, ago - WHOLE) * 1000), repository: { full_name: repository }, actor: { login: who }, triggering_actor: { login: who },
  head_repository: { full_name: `${owner}/${repository.split('/')[1]}` }, pull_requests: pull ? [{ number: pull }] : [], event: 'push',
})

const age = ({ run_started_at: from }) => (Date.now() - Date.parse(from)) / 1000

function jobsOf(run) {
  const isOver = run.status === 'completed'
  const broke = run.conclusion === 'failure'
  // GitHub only names a job once it can start.
  return PLAN.filter(([, from]) => run.status !== 'queued' && (isOver || age(run) >= from)).map(([name, from, usual], index) => {
    const start = Date.parse(run.run_started_at) + from * 1000
    const long = broke && index === BREAKS ? BREAKS_AFTER : usual
    const isDone = isOver || age(run) >= from + long
    const conclusion = !broke || index < BREAKS ? 'success' : index === BREAKS ? 'failure' : index === PLAN.length - 1 ? 'skipped' : 'success'
    const step = (name, a, b, conclusion = 'success') => ({
      name, status: isDone ? 'completed' : 'in_progress', conclusion: isDone ? conclusion : null,
      started_at: iso(start + a * 1000), completed_at: isDone ? iso(start + b * 1000) : null,
    })
    return {
      name, status: isDone ? 'completed' : 'in_progress', conclusion: isDone ? conclusion : null,
      started_at: iso(start), completed_at: isDone ? iso(start + long * 1000) : null,
      steps: conclusion === 'skipped' ? [] : [
        step('Set up job', 0, 2), step('Run actions/checkout@v5', 2, 6),
        step('Run npm test', 6, long - 1, conclusion), step('Post Run actions/checkout@v5', long - 1, long),
      ],
    }
  })
}

const pipelines = (own) => {
  const all = [
    run(20, 'fix/watch-renames', 128, 'Watch renamed files on Windows', 'me', own),
    run(19, 'fix/tide-dst', 131, 'Tide table skips the hour of summer time', 'ida', ['in_progress', null, 58]),
    run(18, 'feat/berth-map', 127, 'Berth map: zoom to a pier', 'jonas', ['queued', null, 12]),
    run(17, 'main', null, 'Merge pull request #126', 'mei', ['completed', 'success', 5800]),
    run(16, 'main', null, 'Update the readme', 'zoe', ['completed', 'failure', 9000], 'zoe'),
  ]
  const elsewhere = [
    run(32, 'feat/tide-alerts', 14, 'Warn before low water', 'me', ['in_progress', null, 96], 'me', 'me/harbour-api'),
    run(31, 'main', null, 'Merge pull request #13', 'me', ['completed', 'success', 7300], 'me', 'me/harbour-api'),
    run(41, 'main', null, 'Add a page about moorings', 'me', ['completed', 'success', 420], 'me', 'me/docs'),
  ]
  const repositories = ['me/app', 'me/harbour-api', 'me/docs'].map((name) => ({ full_name: name, pushed_at: iso(START - 60_000), archived: false }))
  const now = () => [...all, ...elsewhere].map((run) => (run.status === 'in_progress' && age(run) >= WHOLE ? { ...run, status: 'completed', conclusion: 'success' } : run))
  return {
    repository: { host: 'github.com', name: 'me/app', branch: 'fix/watch-renames' },
    connections: [{ name: 'github', host: 'github.com', login: 'ok' }],
    get(site, path) {
      if (path === '/user') return { login: 'me' }
      if (path.startsWith('/user/repos')) return repositories
      const id = /runs\/(\d+)\/jobs/.exec(path)?.[1]
      return id === undefined ? { workflow_runs: now().filter((run) => path.startsWith(`/repos/${run.repository.full_name}/`)) } : { jobs: jobsOf(now().find((run) => run.id === Number(id))) }
    },
  }
}

nox.example({
  Running: pipelines(['in_progress', null, 133]),
  Failed: pipelines(['completed', 'failure', 400]),
  Passed: pipelines(['completed', 'success', 500]),
})
