import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { test } from 'node:test'
import { runInNewContext } from 'node:vm'

interface Item { id: string; text: string; repo: string | null; done: boolean; by?: { session: string | null } }
interface Todo { id: string; text: string; repository: { host: string; name: string } | null; session: string | null; addedAt: number }

// A plain script, as the panel loads it.
const { shortName, inGroups, received, moved } = runInNewContext(
  `${readFileSync(join(import.meta.dirname, '../plugins/todo/todo.js'), 'utf8')};
  ({ shortName, inGroups, received, moved })`,
) as {
  shortName: (repo: string | null, known: (string | null)[]) => string
  inGroups: (items: Item[], shown: string | null) => { here: Item[]; others: [string | null, Item[]][]; done: Item[] }
  received: (items: Item[], todos: Todo[]) => Item[]
  moved: (items: Item[], id: string, beside: string[], to: number) => Item[]
}

const item = (id: string, repo: string | null = 'me/app', done = false): Item => ({ id, text: id, repo, done })
/** As the panel reads them from its rows. */
const idsBeside = (items: Item[], id: string): string[] => items.filter((item) => !item.done && item.repo === 'me/app' && item.id !== id).map((item) => item.id)
const ids = (items: Item[]): string => items.map(({ id }) => id).join(' ')

test('says a repository without its owner, unless that is not clear', () => {
  assert.equal(shortName('me/app', ['me/app', 'me/docs', null]), 'app')
  assert.equal(shortName('me/app', ['me/app', 'you/app']), 'me/app')
  assert.equal(shortName(null, []), 'General')
  assert.equal(shortName('me/general', []), 'me/general')
})

test('puts the repository of the user first, and General last', () => {
  const items = [item('a', null), item('b', 'me/zoo'), item('c'), item('d', 'me/app', true), item('e', 'me/docs'), item('f')]
  const { here, others, done } = inGroups(items, 'me/app')
  assert.equal(ids(here), 'c f')
  assert.deepEqual([...others].map(([repo, items]) => [repo, ids(items)]), [['me/docs', 'e'], ['me/zoo', 'b'], [null, 'a']])
  assert.equal(ids(done), 'd')
  assert.equal(ids(inGroups(items, null).here), 'a')
})

test('moves an item to each place, and leaves the rest as it is', () => {
  const items = [item('a'), item('x', null), item('b'), item('y', 'me/app', true), item('c')]
  const open = (list: Item[]): string => ids(inGroups(list, 'me/app').here)
  const to = (id: string, place: number): Item[] => moved(items, id, idsBeside(items, id), place)
  assert.equal(open(to('a', 2)), 'b c a')
  assert.equal(open(to('a', 1)), 'b a c')
  assert.equal(open(to('c', 0)), 'c a b')
  assert.equal(open(to('b', 1)), 'a b c')
  for (const list of [to('a', 2), to('c', 0)]) assert.equal(ids(list.filter(({ id }) => 'xy'.includes(id))), 'x y')
})

test('moves in a list that another panel changed meanwhile', () => {
  const beside = idsBeside([item('a'), item('b'), item('c')], 'a')
  assert.equal(ids(moved([item('new'), item('a'), item('b'), item('c')], 'a', beside, 1)), 'new b a c')
  assert.equal(ids(moved([item('a'), item('b')], 'a', beside, 1)), 'b a', 'the one after it is gone')
  const without = [item('b'), item('c')]
  assert.equal(moved(without, 'a', beside, 1), without, 'it is gone itself')
  const alone = [item('a')]
  assert.equal(moved(alone, 'a', beside, 1), alone, 'both beside it are gone')
})

test('puts what Claude added on top, once', () => {
  const todos: Todo[] = [
    { id: 'old', text: 'Test it', repository: { host: 'github.com', name: 'me/app' }, session: 'Fix it', addedAt: 1 },
    { id: 'new', text: 'Call Ida', repository: null, session: null, addedAt: 2 },
  ]
  const items = received([item('a')], todos)
  assert.deepEqual(JSON.parse(JSON.stringify(items)), [
    { id: 'new', text: 'Call Ida', repo: null, done: false, by: { session: null } },
    { id: 'old', text: 'Test it', repo: 'me/app', done: false, by: { session: 'Fix it' } },
    item('a'),
  ])
  assert.equal(received(items, todos), items)
})
