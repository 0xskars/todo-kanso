import { assert, test } from 'orca/testing'
import type { Todo } from './model'
import {
  fileHash,
  mergeFiles,
  parseFolderStatuses,
  parseSynced,
  parseTodoFile,
  pickFolder,
  projectFolders,
  planWrites,
  serializeTodo,
  shouldWrite,
  todoPath,
  type FileTodo,
  type Folders
} from './todofile'

const T0 = Date.parse('2026-12-01T10:00:00.000Z')

const todo = (over: Partial<Todo>): Todo => ({
  id: 'a1',
  ref: 'WEB-1',
  title: 'Fix login',
  status: 'ready',
  priority: null,
  tags: [],
  description: '',
  notes: '',
  links: [],
  sessions: [],
  project: 'web',
  order: 0,
  createdAt: T0,
  updatedAt: T0,
  doneAt: null,
  parentId: null,
  ...over
})

const fileFields = (t: Todo): FileTodo => {
  const { sessions: _s, project: _p, order: _o, parentId: _pa, ...rest } = t
  return rest
}

test('a to-do file reads like markdown with frontmatter', () => {
  const text = serializeTodo(
    todo({
      title: 'Fix: the "login" bug',
      status: 'done',
      priority: 'high',
      tags: ['auth', 'web'],
      links: ['https://github.com/acme/web/issues/7'],
      description: 'Steps:\n- [x] Safari',
      notes: 'Asked Sam',
      doneAt: T0 + 1000
    })
  )
  assert.equal(
    text,
    [
      '---',
      'id: a1',
      'ref: WEB-1',
      'title: "Fix: the \\"login\\" bug"',
      'status: done',
      'priority: high',
      'labels: [auth, web]',
      'links:',
      '  - https://github.com/acme/web/issues/7',
      'created: 2026-12-01T10:00:00.000Z',
      'updated: 2026-12-01T10:00:00.000Z',
      'completed: 2026-12-01T10:00:01.000Z',
      '---',
      '',
      'Steps:\n- [x] Safari',
      '',
      '## Notes',
      '',
      'Asked Sam',
      ''
    ].join('\n')
  )
})

test('files round-trip: tricky titles, multi-line markdown, empty fields', () => {
  const cases: Partial<Todo>[] = [
    {},
    { title: 'a: b # c' },
    { title: "it's \"quoted\" and 'single'" },
    { title: '  spaces  around'.trim() + ' #1' },
    { title: 'null' },
    { title: '42' },
    { title: '- starts with a dash' },
    { title: '[bracketed], {braced}' },
    { title: 'emoji 🚀 and ünïcode' },
    { title: 'back\\slash and tab\there' },
    { tags: ['a,b', 'null', '12', 'x-y'] },
    { links: ['https://example.com/a?b=c#d', 'https://github.com/acme/web/pull/3'] },
    {
      description: '# Heading\n\n```ts\nconst a = 1\n---\n```\n\n    indented\n- [ ] item',
      notes: 'line 1\n\nline 3'
    },
    { description: 'Has its own\n\n## Notes\n\nin the description', notes: 'real notes' },
    { description: '', notes: 'only notes' },
    { description: 'only description', notes: '' },
    { status: 'done', doneAt: T0 + 5, priority: 'low' },
    { status: 'backlog', priority: 'med', createdAt: 0 }
  ]
  for (const over of cases) {
    const t = fileFields(todo(over))
    const parsed = parseTodoFile(serializeTodo(t))
    assert.deepEqual(parsed, t, JSON.stringify(over))
    assert.equal(fileHash(parsed as FileTodo), fileHash(t))
  }
})

test('hand-written files are read leniently; broken ones say why', () => {
  const parsed = parseTodoFile(
    "---\r\ntitle: 'Write it''s docs'\r\nstatus: review\r\npriority: Medium\r\nlabels:\r\n- '#Docs'\r\n- docs\r\nlinks: [acme/web#3, not a link]\r\nextra: ignored\r\n---\r\nBody text\r\n"
  )
  assert.deepEqual(parsed, {
    id: '',
    ref: '',
    title: "Write it's docs",
    status: 'review',
    priority: 'med',
    tags: ['docs'],
    links: ['https://github.com/acme/web/issues/3'],
    description: 'Body text',
    notes: '',
    createdAt: 0,
    updatedAt: 0,
    doneAt: null
  })
  assert.equal(parseTodoFile('just text'), 'missing frontmatter: the file must start with a --- line')
  assert.equal(parseTodoFile('---\ntitle: x\n'), 'missing the --- line that closes the frontmatter')
  assert.equal(parseTodoFile('---\nstatus: ready\n---\n'), 'title is missing')
  assert.match(parseTodoFile('---\ntitle: x\nstatus: later\n---\n') as string, /status must be/)
  assert.match(parseTodoFile('---\ntitle: x\npriority: urgent\n---\n') as string, /priority must be/)
  assert.match(parseTodoFile('---\ntitle: x\ncreated: yesterday\n---\n') as string, /created is not a date/)
  assert.equal(parseTodoFile('---\ntitle: "unclosed\n---\n'), 'a quoted value is not valid')
})

test('the folder is the main checkout, else main or master, else the first', () => {
  assert.equal(pickFolder([]), null)
  assert.equal(pickFolder([{ path: '/a', branch: 'feat', primary: false }, { path: '/b', branch: 'x', primary: true }]), '/b')
  assert.equal(pickFolder([{ path: '/a', branch: 'feat', primary: false }, { path: '/b', branch: 'main', primary: false }]), '/b')
  assert.equal(pickFolder([{ path: '/a', branch: 'feat', primary: false }]), '/a')
})

test('a project’s folder is its linked repo, else the repo named like it; unclaimed repos keep their name', () => {
  const checkout = (project: string, path: string, primary = true) => ({ project, path, branch: 'main', primary })
  const map = projectFolders(
    [
      { name: 'Website', repo: 'Web' },
      { name: 'web', repo: null },
      { name: 'API', repo: null },
      { name: 'Docs', repo: 'docs' }
    ],
    [checkout('web', '/wt/web-feature', false), checkout('web', '/src/web'), checkout('api', '/src/api'), checkout('tools', '/src/tools')]
  )
  assert.deepEqual([...map], [
    ['website', { name: 'Website', path: '/src/web' }],
    ['api', { name: 'API', path: '/src/api' }],
    ['tools', { name: 'tools', path: '/src/tools' }]
  ])
})

const folders: Folders = new Map([['web', { name: 'web', path: '/repo/web/' }], ['api', { name: 'api', path: '/repo/api' }]])

test('writes only changed files, deletes removed, moved and renamed ones, keeps unmapped ones', () => {
  const a = todo({ id: 'a', ref: 'WEB-1' })
  const b = todo({ id: 'b', ref: 'API-1', project: 'api' })
  const c = todo({ id: 'c', ref: 'K-1', project: null })
  const d = todo({ id: 'd', ref: 'OLD-1', project: 'old' })
  assert.equal(todoPath('/repo/web/', 'WEB-1'), '/repo/web/.kanso/todos/WEB-1.md')
  const synced = {
    '/repo/web/.kanso/todos/WEB-1.md': { id: 'a', hash: fileHash(a), project: 'web' },
    '/repo/web/.kanso/todos/WEB-9.md': { id: 'gone', hash: 'x', project: 'web' },
    '/repo/web/.kanso/todos/WEB-2.md': { id: 'b', hash: 'x', project: 'web' },
    '/repo/web/.kanso/todos/idea.md': { id: 'a', hash: 'x', project: 'web' },
    '/repo/old/.kanso/todos/OLD-1.md': { id: 'd', hash: 'x', project: 'old' }
  }
  const plan = planWrites([a, b, c, d], folders, synced)
  assert.deepEqual(plan.write.map((w) => w.path), ['/repo/api/.kanso/todos/API-1.md'])
  assert.deepEqual(plan.write[0].record, { id: 'b', hash: fileHash(b), project: 'api' })
  assert.deepEqual(plan.remove.sort(), [
    '/repo/web/.kanso/todos/WEB-2.md',
    '/repo/web/.kanso/todos/WEB-9.md',
    '/repo/web/.kanso/todos/idea.md'
  ])
  const edited = planWrites([{ ...a, title: 'Fix logout' }], folders, synced)
  assert.deepEqual(edited.write.map((w) => w.path), ['/repo/web/.kanso/todos/WEB-1.md'])
  assert.deepEqual(planWrites([{ ...a, updatedAt: T0 + 9, sessions: [] }], folders, synced).write, [])
})

test('a file is not overwritten when it holds another to-do or a newer outside change', () => {
  const a = todo({ id: 'a', updatedAt: T0 + 10 })
  const rec = { id: 'a', hash: fileHash(todo({ id: 'a' })), project: 'web' }
  assert.ok(shouldWrite(null, a, undefined))
  assert.ok(shouldWrite(serializeTodo(todo({ id: 'a' })), a, rec))
  assert.ok(!shouldWrite(serializeTodo(todo({ id: 'other' })), a, rec))
  assert.ok(!shouldWrite(serializeTodo(todo({ id: 'a', title: 'Pulled', updatedAt: T0 + 20 })), a, rec))
  assert.ok(shouldWrite(serializeTodo(todo({ id: 'a', title: 'Older', updatedAt: T0 + 5 })), a, rec))
})

test('refresh: new files add, changed files update, deleted files remove; both changed, newest wins', () => {
  const dir = '/repo/web/.kanso/todos'
  const a = todo({ id: 'a', ref: 'WEB-1', title: 'A', updatedAt: T0 })
  const b = todo({ id: 'b', ref: 'WEB-2', title: 'B', updatedAt: T0 })
  const c = todo({ id: 'c', ref: 'WEB-3', title: 'C', updatedAt: T0 })
  const keep = todo({ id: 'k', ref: 'WEB-4', title: 'Local newer', updatedAt: T0 + 50 })
  const synced = parseSynced({
    [`${dir}/WEB-1.md`]: { id: 'a', hash: fileHash(a), project: 'web' },
    [`${dir}/WEB-2.md`]: { id: 'b', hash: fileHash(b), project: 'web' },
    [`${dir}/WEB-3.md`]: { id: 'c', hash: fileHash(c), project: 'web' },
    [`${dir}/WEB-4.md`]: { id: 'k', hash: fileHash({ ...keep, title: 'Synced' }), project: 'web' },
    '/elsewhere/.kanso/todos/X-1.md': { id: 'x', hash: 'h', project: 'x' },
    bad: 'dropped'
  })
  const files = [
    // Hand edit without touching `updated`: the file wins.
    { path: `${dir}/WEB-1.md`, project: 'Web', text: serializeTodo({ ...a, title: 'A edited', status: 'done', doneAt: T0 }) },
    { path: `${dir}/WEB-2.md`, project: 'Web', text: serializeTodo(b) },
    { path: `${dir}/WEB-4.md`, project: 'Web', text: serializeTodo({ ...keep, title: 'File older', updatedAt: T0 + 10 }) },
    { path: `${dir}/new.md`, project: 'Web', text: '---\ntitle: From an agent\n---\nDo it' },
    { path: `${dir}/broken.md`, project: 'Web', text: 'oops' }
  ]
  const merged = mergeFiles([a, b, c, keep], files, [dir], synced, T0 + 100, () => 'n1')
  assert.deepEqual(
    merged.todos.map((t) => [t.id, t.title, t.status, t.updatedAt - T0]),
    [
      ['a', 'A edited', 'done', 100],
      ['b', 'B', 'ready', 0],
      ['k', 'Local newer', 'ready', 50],
      ['n1', 'From an agent', 'ready', 100]
    ]
  )
  assert.equal(merged.todos[3].description, 'Do it')
  assert.equal(merged.todos[3].project, 'web')
  assert.deepEqual(merged.summary, { added: 1, updated: 1, removed: 1, errors: [{ file: `${dir}/broken.md`, error: 'missing frontmatter: the file must start with a --- line' }] })
  assert.deepEqual(Object.keys(merged.synced).sort(), [
    '/elsewhere/.kanso/todos/X-1.md',
    `${dir}/WEB-1.md`,
    `${dir}/WEB-2.md`,
    `${dir}/WEB-4.md`,
    `${dir}/new.md`
  ])
  // The local change still wins: its file is rewritten on the next write.
  assert.equal(planWrites(merged.todos, folders, merged.synced).write.some((w) => w.todo.id === 'k'), true)
})

test('a file renamed by hand moves its to-do instead of removing it', () => {
  const dir = '/repo/web/.kanso/todos'
  const a = todo({ id: 'a' })
  const synced = { [`${dir}/WEB-1.md`]: { id: 'a', hash: fileHash(a), project: 'web' } }
  const merged = mergeFiles([a], [{ path: `${dir}/renamed.md`, project: 'web', text: serializeTodo(a) }], [dir], synced, T0, () => 'n')
  assert.deepEqual(merged.summary, { added: 0, updated: 0, removed: 0, errors: [] })
  assert.deepEqual(merged.todos, [a])
})

test('sub-issues: parent round-trips, Refresh resolves it, an unknown address is reported', () => {
  const dir = '/repo/web/.kanso/todos'
  const folders: Folders = new Map([['web', { name: 'web', path: '/repo/web' }]])
  const parent = todo({ id: 'p', ref: 'WEB-1', title: 'Parent' })
  const child = todo({ id: 'c', ref: 'WEB-2', title: 'Child', parentId: 'p' })
  const plan = planWrites([parent, child], folders, {})
  const text = plan.write.find((w) => w.todo.id === 'c')!.text
  assert.match(text, /^ref: WEB-2\nparent: WEB-1$/m)
  assert.ok(!plan.write.find((w) => w.todo.id === 'p')!.text.includes('parent:'), 'only when set')
  assert.equal((parseTodoFile(text) as FileTodo).parent, 'WEB-1')
  assert.equal(fileHash(parent), fileHash({ ...parent, parent: null }), 'files without a parent hash as before')

  const synced = Object.fromEntries(plan.write.map((w) => [w.path, w.record]))
  const same = mergeFiles([parent, child], plan.write.map((w) => ({ path: w.path, project: 'web', text: w.text })), [dir], synced, T0, () => 'n')
  assert.deepEqual(same.summary, { added: 0, updated: 0, removed: 0, errors: [] })

  const files = [
    { path: `${dir}/a.md`, project: 'web', text: '---\ntitle: Under one\nparent: web-1\n---\n' },
    { path: `${dir}/b.md`, project: 'web', text: '---\ntitle: Lost\nparent: WEB-99\n---\n' }
  ]
  let n = 0
  const merged = mergeFiles([parent], files, [dir], {}, T0, () => `n${++n}`)
  assert.deepEqual(merged.todos.map((t) => [t.title, t.parentId]), [['Parent', null], ['Under one', 'p'], ['Lost', null]])
  assert.deepEqual(merged.summary.errors.map((e) => e.file), [`${dir}/b.md`])
  assert.match(merged.summary.errors[0].error, /WEB-99/)
})

test('folder statuses read back: known states only, problems kept, keys lower-case', () => {
  const read = parseFolderStatuses({
    Web: { state: 'ok', files: 3, problems: [{ file: 'a.md', error: 'title is missing' }, { file: 1 }], at: 5 },
    api: { state: 'weird' },
    docs: 'junk'
  })
  assert.deepEqual(read, { web: { state: 'ok', files: 3, problems: [{ file: 'a.md', error: 'title is missing' }], at: 5 } })
  assert.deepEqual(parseFolderStatuses([]), {})
})
