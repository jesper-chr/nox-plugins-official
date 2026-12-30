// What the panel knows about its list, without the page, so that it can be tested. An item is { id, text, repo, done }, and
// one that Claude added has `by` too: { session }, the name of the session, or null for another program.
// The list is stored in the order of the user. `repo` is owner/name, or null for what belongs to no repository.

/** What has no repository is called this on screen only: a repository can have this name too. */
const GENERAL = 'General'

/** Without the owner, unless another one in `known` has the same name, or it is the one that we use ourselves. */
function shortName(repo, known) {
  if (repo === null) return GENERAL
  const last = (name) => name.slice(name.lastIndexOf('/') + 1)
  const isTwice = known.some((other) => other && other !== repo && last(other) === last(repo))
  return isTwice || last(repo).toLowerCase() === GENERAL.toLowerCase() ? repo : last(repo)
}

/** What is open in `shown`, the other repositories as [repo, items] with null at the end, and what is done. */
function inGroups(items, shown) {
  const open = items.filter(({ done }) => !done)
  const others = [...new Set(open.map(({ repo }) => repo))].filter((repo) => repo !== shown)
  const name = (repo) => shortName(repo, [shown, ...others])
  others.sort((a, b) => (a === null) - (b === null) || name(a).localeCompare(name(b)))
  return {
    here: open.filter(({ repo }) => repo === shown),
    others: others.map((repo) => [repo, open.filter((item) => item.repo === repo)]),
    done: items.filter(({ done }) => done),
  }
}

/** With what came from Claude on top, the newest first. One can come twice, when Nox didn't hear that it is here. */
function received(items, todos) {
  const added = todos.filter(({ id }) => !items.some((item) => item.id === id))
  if (added.length === 0) return items
  return [...added.map(({ id, text, repository, session }) => ({ id, text, repo: repository?.name ?? null, done: false, by: { session } })).reverse(), ...items]
}

/** With this one at place `to` among `beside`, the ids of the others in its list on screen. It goes by its neighbours, so `items` can be
 *  newer than what is on screen. The same list when it or both neighbours are gone. */
function moved(items, id, beside, to) {
  const item = items.find((item) => item.id === id)
  const others = items.filter((other) => other !== item)
  const placeOf = (id) => others.findIndex((other) => other.id === id)
  const next = placeOf(beside[to])
  const previous = placeOf(beside[to - 1])
  if (!item || (next < 0 && previous < 0)) return items
  return others.toSpliced(next >= 0 ? next : previous + 1, 0, item)
}
