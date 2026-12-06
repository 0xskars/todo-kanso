import { assert, test } from 'orca/testing'
import type { Todo } from './model'
import { findByRef, parseRefState, prefixCandidates, renamePrefix, retirePrefix, withRefs, type RefState } from './refs'

const todo = (over: Partial<Todo>): Todo => ({
  id: 'x',
  ref: '',
  title: 'x',
  status: 'ready',
  priority: null,
  tags: [],
  description: '',
  notes: '',
  links: [],
  sessions: [],
  project: null,
  order: 0,
  createdAt: 0,
  updatedAt: 0,
  doneAt: null,
  parentId: null,
  ...over
})

const empty: RefState = { prefixes: {}, next: {} }
const refsOf = (todos: Todo[]): Record<string, string> => Object.fromEntries(todos.map((t) => [t.id, t.ref]))

test('prefixes come from the project name: initials of several words, else its first letters', () => {
  assert.equal(prefixCandidates('web')[0], 'WEB')
  assert.equal(prefixCandidates('todo-kanso')[0], 'TK')
  assert.equal(prefixCandidates('myCoolApp')[0], 'MCA')
  assert.equal(prefixCandidates('Café')[0], 'CAF')
  assert.equal(prefixCandidates('x')[0], 'X2')
  assert.equal(prefixCandidates('日本')[0], 'PRJ')
  assert.ok(prefixCandidates('a b c d e f').every((p) => /^[A-Z0-9]{2,4}$/.test(p)))
})

test('existing to-dos get refs oldest first, per project; no project is K', () => {
  const { todos, state, changed } = withRefs(
    [
      todo({ id: 'c', project: 'web', createdAt: 3 }),
      todo({ id: 'a', project: 'Web', createdAt: 1 }),
      todo({ id: 'b', project: null, createdAt: 2 }),
      todo({ id: 'd', project: 'api', createdAt: 4 })
    ],
    empty
  )
  assert.ok(changed)
  assert.deepEqual(refsOf(todos), { c: 'WEB-2', a: 'WEB-1', b: 'K-1', d: 'API-1' })
  assert.deepEqual(state, { prefixes: { web: 'WEB', api: 'API' }, next: { WEB: 3, K: 2, API: 2 } })
  assert.equal(withRefs(todos, state).changed, false)
})

test('prefixes stay unique across projects and stable once given', () => {
  const first = withRefs([todo({ id: 'a', project: 'web' })], empty)
  const second = withRefs([...first.todos, todo({ id: 'b', project: 'webapp', createdAt: 1 })], first.state)
  assert.deepEqual(refsOf(second.todos), { a: 'WEB-1', b: 'WEBA-1' })
  // `web` keeps WEB even with no to-dos left; a newcomer still can't take it.
  const third = withRefs([todo({ id: 'c', project: 'Webby' })], second.state)
  assert.equal(third.todos[0].ref, 'WEBB-1')
})

test('numbers are never reused, and moving project gives the next number of the new prefix', () => {
  const start = withRefs([todo({ id: 'a', project: 'web' }), todo({ id: 'b', project: 'web', createdAt: 1 })], empty)
  const afterRemove = withRefs([start.todos[0], todo({ id: 'c', project: 'web', createdAt: 2 })], start.state)
  assert.deepEqual(refsOf(afterRemove.todos), { a: 'WEB-1', c: 'WEB-3' })
  const moved = withRefs([{ ...afterRemove.todos[0], project: 'api' }, afterRemove.todos[1]], afterRemove.state)
  assert.deepEqual(refsOf(moved.todos), { a: 'API-1', c: 'WEB-3' })
  const back = withRefs([{ ...moved.todos[0], project: 'web' }, moved.todos[1]], moved.state)
  assert.equal(back.todos[0].ref, 'WEB-4')
})

test('a duplicate ref goes to the newer to-do; refs from files push the counter past them', () => {
  const { todos, state } = withRefs(
    [todo({ id: 'old', ref: 'WEB-7', project: 'web' }), todo({ id: 'new', ref: 'WEB-7', project: 'web', createdAt: 5 })],
    { prefixes: { web: 'WEB' }, next: { WEB: 2 } }
  )
  assert.deepEqual(refsOf(todos), { old: 'WEB-7', new: 'WEB-8' })
  assert.equal(state.next.WEB, 9)
})

test('a renamed project keeps its prefix; a deleted one’s to-dos keep their refs and its prefix is never given again', () => {
  const start = withRefs([todo({ id: 'a', project: 'web' }), todo({ id: 'b', project: 'api', createdAt: 1 })], empty)
  const renamed = renamePrefix(start.state, 'web', 'Website')
  assert.deepEqual(renamed.prefixes, { website: 'WEB', api: 'API' })
  const after = withRefs([{ ...start.todos[0], project: 'Website' }, start.todos[1], todo({ id: 'c', project: 'Website', createdAt: 2 })], renamed)
  assert.deepEqual(refsOf(after.todos), { a: 'WEB-1', b: 'API-1', c: 'WEB-2' })
  assert.equal(renamePrefix(renamed, 'Website', 'WEBSITE'), renamed, 'case only: nothing moves')

  const retired = retirePrefix(after.state, 'website')
  assert.deepEqual(retired.retired, ['WEB'])
  const loose = withRefs([...after.todos.map((t) => (t.project === 'Website' ? { ...t, project: null } : t)), todo({ id: 'd', project: 'web', createdAt: 3 })], retired)
  assert.deepEqual(refsOf(loose.todos), { a: 'WEB-1', b: 'API-1', c: 'WEB-2', d: 'WE-1' })
  // Moving into another project still gives a new ref there.
  const moved = withRefs([{ ...loose.todos[0], project: 'api' }], loose.state)
  assert.equal(moved.todos[0].ref, 'API-2')
  assert.deepEqual(parseRefState(JSON.parse(JSON.stringify(loose.state))), loose.state)
})

test('refs are found case-insensitively; bad stored state is dropped', () => {
  const todos = [todo({ id: 'a', ref: 'WEB-12' })]
  assert.equal(findByRef(todos, ' web-12 ')?.id, 'a')
  assert.equal(findByRef(todos, 'web-1'), undefined)
  assert.deepEqual(parseRefState({ prefixes: { web: 'WEB', x: 'lower', y: 3 }, next: { WEB: 4, K: -1, A: 1.5 } }), {
    prefixes: { web: 'WEB' },
    next: { WEB: 4 }
  })
  assert.deepEqual(parseRefState(null), empty)
})
