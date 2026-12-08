import { assert, test } from 'orca/testing'
import { isListFile, itemHash, listItemFile, listPath, parseList, patchList, splitListPath, type ListItem, type ListTodo } from './listfile'
import { parseTodoFile } from './todofile'

const EXAMPLE = [
  '---',
  'kanso: list',
  '---',
  '',
  '## Doing',
  '- [ ] GEN-2 Ship dark mode !high #ui acme/web#42 due:2026-12-20',
  '  Follow the system theme in every view.',
  '  - [x] GEN-5 Theme tokens #ui',
  '  - [ ] GEN-7 Details drawer !med @review',
  '',
  '## Ready',
  '- [ ] GEN-9 Rotate the deploy token !high #security',
  ''
].join('\n')

const HEAD = ['---', 'kanso: list', '---', '']
const GEN2 = ['- [ ] GEN-2 Ship dark mode !high #ui acme/web#42 due:2026-12-20', '  Follow the system theme in every view.']
const GEN5 = '  - [x] GEN-5 Theme tokens #ui'
const GEN7 = '  - [ ] GEN-7 Details drawer !med @review'
const GEN9 = '- [ ] GEN-9 Rotate the deploy token !high #security'

const item = (text: string, key: string): ListItem => {
  const found = parseList(text).items.find((i) => i.key === key)
  assert.ok(found, `no item ${key}`)
  return found
}

const todo = (over: Partial<ListTodo>): ListTodo => ({
  ref: '',
  title: 'Untitled',
  status: 'ready',
  priority: null,
  tags: [],
  links: [],
  extra: '',
  description: '',
  parent: null,
  ...over
})

test('the list example reads into items with their sections, tokens and sub-issues', () => {
  assert.ok(isListFile(EXAMPLE))
  assert.ok(!isListFile('---\ntitle: Fix login\n---\n\nkanso: list\n'))
  const { items, errors } = parseList(EXAMPLE)
  assert.deepEqual(errors, [])
  assert.deepEqual(items, [
    {
      ref: 'GEN-2',
      title: 'Ship dark mode',
      status: 'doing',
      priority: 'high',
      tags: ['ui'],
      links: ['https://github.com/acme/web/issues/42'],
      extra: 'due: 2026-12-20',
      description: 'Follow the system theme in every view.',
      parent: null,
      key: 'GEN-2',
      depth: 0,
      start: 5,
      end: 7
    },
    {
      ref: 'GEN-5',
      title: 'Theme tokens',
      status: 'done',
      priority: null,
      tags: ['ui'],
      links: [],
      extra: '',
      description: '',
      parent: 'GEN-2',
      key: 'GEN-5',
      depth: 1,
      start: 7,
      end: 8
    },
    {
      ref: 'GEN-7',
      title: 'Details drawer',
      status: 'review',
      priority: 'med',
      tags: [],
      links: [],
      extra: '',
      description: '',
      parent: 'GEN-2',
      key: 'GEN-7',
      depth: 1,
      start: 8,
      end: 9
    },
    {
      ref: 'GEN-9',
      title: 'Rotate the deploy token',
      status: 'ready',
      priority: 'high',
      tags: ['security'],
      links: [],
      extra: '',
      description: '',
      parent: null,
      key: 'GEN-9',
      depth: 0,
      start: 11,
      end: 12
    }
  ])
})

test('section names have aliases; other headings and items before any section', () => {
  const text = [
    '- [ ] Loose end',
    '## Someday',
    '- [ ] GEN-1 Learn the tools',
    '## In Progress',
    '- [ ] GEN-2 Fix login',
    '## Notes',
    'Plain text stays.',
    '- [ ] GEN-3 Still in progress',
    '## To do',
    '- [x] GEN-4 Done anyway @doing',
    '* [ ] GEN-8 Starred item',
    '## In review',
    '- [ ] GEN-5 Check copy',
    '## Shipped',
    '- [ ] GEN-6 Old work',
    '## WIP',
    '- [ ] GEN-7 Doing again'
  ].join('\n')
  assert.deepEqual(
    parseList(text).items.map((i) => [i.key, i.status]),
    [
      ['new-1', 'ready'],
      ['GEN-1', 'backlog'],
      ['GEN-2', 'doing'],
      ['GEN-3', 'doing'],
      ['GEN-4', 'done'],
      ['GEN-8', 'ready'],
      ['GEN-5', 'review'],
      ['GEN-6', 'done'],
      ['GEN-7', 'doing']
    ]
  )
})

test('items without an address get new-1, new-2 in file order; a bad item is reported', () => {
  const text = ['- [ ] Buy milk', '  - [ ] Oat milk +shop', '- [ ] GEN-3 Call sam', '- [ ]', '- [ ] Book flights', '- [ ] GEN-3 Call sam again'].join('\n')
  const { items, errors } = parseList(text)
  assert.deepEqual(
    items.map((i) => [i.key, i.title, i.parent]),
    [
      ['new-1', 'Buy milk', null],
      ['new-2', 'Oat milk +shop', null],
      ['GEN-3', 'Call sam', null],
      ['new-3', 'Book flights', null]
    ]
  )
  assert.deepEqual(errors, [
    { line: 4, error: 'the item has no title' },
    { line: 6, error: 'GEN-3 is listed twice' }
  ])
})

test('an item as a single file reads back the same', () => {
  for (const key of ['GEN-2', 'GEN-5', 'GEN-7']) {
    const it = item(EXAMPLE, key)
    const text = listItemFile(it)
    assert.ok(!/^(id|created|updated|completed):/m.test(text))
    const back = parseTodoFile(text)
    assert.ok(typeof back !== 'string', String(back))
    assert.deepEqual(
      {
        ref: back.ref,
        title: back.title,
        status: back.status,
        priority: back.priority,
        tags: back.tags,
        links: back.links,
        extra: back.extra ?? '',
        description: back.description,
        parent: back.parent ?? null
      },
      {
        ref: it.ref,
        title: it.title,
        status: it.status,
        priority: it.priority,
        tags: it.tags,
        links: it.links,
        extra: it.extra,
        description: it.description,
        parent: it.parent
      }
    )
  }
})

test('set rewrites only that item; every other byte stays', () => {
  const same = patchList(EXAMPLE, [{ kind: 'set', key: 'GEN-2', todo: item(EXAMPLE, 'GEN-2') }])
  assert.equal(same, EXAMPLE)
  const crlf = EXAMPLE.replace(/\n/g, '\r\n')
  const out = patchList(crlf, [
    { kind: 'set', key: 'GEN-9', todo: { ...item(EXAMPLE, 'GEN-9'), title: 'Rotate the deploy key', description: 'Before\n---\nAfter' } },
    { kind: 'set', key: 'GEN-7', todo: { ...item(EXAMPLE, 'GEN-7'), status: 'doing' } }
  ])
  assert.equal(
    out,
    [
      ...HEAD,
      '## Doing',
      ...GEN2,
      GEN5,
      '  - [ ] GEN-7 Details drawer !med',
      '',
      '## Ready',
      '- [ ] GEN-9 Rotate the deploy key !high #security',
      '  Before',
      '  ***',
      '  After',
      ''
    ].join('\r\n')
  )
})

test('a status change moves the item to the end of its section, created in canonical order when missing', () => {
  const doing = patchList(EXAMPLE, [{ kind: 'set', key: 'GEN-9', todo: { ...item(EXAMPLE, 'GEN-9'), status: 'doing' } }])
  assert.deepEqual(doing.split('\n'), [...HEAD, '## Doing', ...GEN2, GEN5, GEN7, GEN9, '', '## Ready', ''])
  const backlog = patchList(EXAMPLE, [{ kind: 'set', key: 'GEN-2', todo: { ...item(EXAMPLE, 'GEN-2'), status: 'backlog' } }])
  assert.deepEqual(backlog.split('\n'), [...HEAD, '## Backlog', ...GEN2, GEN5, GEN7, '', '## Doing', '', '## Ready', GEN9, ''])
  const text = ['## Doing', '- [ ] GEN-2 Ship it', '  - [ ] GEN-3 Part one', ''].join('\n')
  assert.equal(
    patchList(text, [{ kind: 'set', key: 'GEN-2', todo: { ...item(text, 'GEN-2'), status: 'done' } }]),
    ['## Doing', '', '## Done', '- [x] GEN-2 Ship it', '  - [ ] GEN-3 Part one @doing', ''].join('\n')
  )
})

test('add appends to its section, or nests under its parent', () => {
  const out = patchList(EXAMPLE, [
    { kind: 'add', todo: todo({ ref: 'GEN-12', title: 'Write release notes', tags: ['docs'] }) },
    { kind: 'add', todo: todo({ ref: 'GEN-13', title: 'Contrast check', status: 'doing', parent: 'GEN-2' }) },
    { kind: 'add', todo: todo({ title: 'Ask sam', status: 'review', parent: 'GEN-40' }) }
  ])
  assert.deepEqual(out.split('\n'), [
    ...HEAD,
    '## Doing',
    ...GEN2,
    GEN5,
    GEN7,
    '  - [ ] GEN-13 Contrast check',
    '',
    '## Ready',
    GEN9,
    '- [ ] GEN-12 Write release notes #docs',
    '',
    '## Review',
    '- [ ] Ask sam ^GEN-40',
    ''
  ])
})

test('remove deletes the item; sub-issues of a removed parent become top-level items in their sections', () => {
  assert.deepEqual(patchList(EXAMPLE, [{ kind: 'remove', key: 'GEN-5' }]).split('\n'), [...HEAD, '## Doing', ...GEN2, GEN7, '', '## Ready', GEN9, ''])
  assert.deepEqual(patchList(EXAMPLE, [{ kind: 'remove', key: 'GEN-2' }]).split('\n'), [
    ...HEAD,
    '## Doing',
    '',
    '## Ready',
    GEN9,
    '',
    '## Review',
    '- [ ] GEN-7 Details drawer !med ^GEN-2',
    '',
    '## Done',
    '- [x] GEN-5 Theme tokens #ui ^GEN-2',
    ''
  ])
})

test('an item keeps its parent when the parent lives elsewhere', () => {
  const text = [...HEAD, '## Doing', '- [ ] KS-1 Lists', '  - [ ] KS-2 Parse', '  - [x] KS-3 Patch', '', '## Ready', '- [ ] KS-4 Docs', ''].join('\n')
  // KS-1 moved to its own file: its sub-issues still name it.
  const moved = patchList(text, [{ kind: 'remove', key: 'KS-1' }])
  assert.deepEqual(moved.split('\n'), [...HEAD, '## Doing', '- [ ] KS-2 Parse ^KS-1', '', '## Ready', '- [ ] KS-4 Docs', '', '## Done', '- [x] KS-3 Patch ^KS-1', ''])
  assert.deepEqual(
    parseList(moved).items.map((i) => [i.key, i.parent, i.depth]),
    [
      ['KS-2', 'KS-1', 0],
      ['KS-4', null, 0],
      ['KS-3', 'KS-1', 0]
    ]
  )
  // Kanso cleared the parent: the token goes.
  const cleared = patchList(moved, [{ kind: 'set', key: 'KS-2', todo: { ...item(moved, 'KS-2'), parent: null } }])
  assert.deepEqual(cleared.split('\n'), [...HEAD, '## Doing', '- [ ] KS-2 Parse', '', '## Ready', '- [ ] KS-4 Docs', '', '## Done', '- [x] KS-3 Patch ^KS-1', ''])
  // A parent not in this file is written as a token; a sub-issue given another parent leaves its nest.
  const elsewhere = patchList(EXAMPLE, [
    { kind: 'set', key: 'GEN-9', todo: { ...item(EXAMPLE, 'GEN-9'), parent: 'GEN-40' } },
    { kind: 'set', key: 'GEN-7', todo: { ...item(EXAMPLE, 'GEN-7'), parent: 'GEN-41' } }
  ])
  assert.deepEqual(elsewhere.split('\n'), [...HEAD, '## Doing', ...GEN2, GEN5, '', '## Ready', `${GEN9} ^GEN-40`, '', '## Review', '- [ ] GEN-7 Details drawer !med ^GEN-41', ''])
  assert.equal(item(elsewhere, 'GEN-7').parent, 'GEN-41')
  // Sub-issues nested under their parent never carry the token.
  const nested = patchList(EXAMPLE, [
    { kind: 'set', key: 'GEN-5', todo: { ...item(EXAMPLE, 'GEN-5'), title: 'Theme colors' } },
    { kind: 'add', todo: todo({ ref: 'GEN-13', title: 'Contrast check', status: 'doing', parent: 'GEN-2' }) }
  ])
  assert.deepEqual(nested.split('\n'), [...HEAD, '## Doing', ...GEN2, '  - [x] GEN-5 Theme colors #ui', GEN7, '  - [ ] GEN-13 Contrast check', '', '## Ready', GEN9, ''])
})

test('address inserts the ref after the checkbox and changes nothing else', () => {
  const text = ['## Ready', '- [ ]  Buy milk #home', '  - [ ] Oat milk', '- [ ] GEN-3 Call sam', ''].join('\n')
  assert.equal(
    patchList(text, [
      { kind: 'address', key: 'new-1', ref: 'GEN-20' },
      { kind: 'address', key: 'new-2', ref: 'GEN-21' },
      { kind: 'address', key: 'GEN-3', ref: 'GEN-22' }
    ]),
    ['## Ready', '- [ ]  GEN-20 Buy milk #home', '  - [ ] GEN-21 Oat milk', '- [ ] GEN-3 Call sam', ''].join('\n')
  )
})

test("itemHash changes only when the item's own lines change", () => {
  const edited = patchList(EXAMPLE, [{ kind: 'set', key: 'GEN-5', todo: { ...item(EXAMPLE, 'GEN-5'), title: 'Theme colors' } }])
  assert.notEqual(itemHash(edited, 'GEN-5'), itemHash(EXAMPLE, 'GEN-5'))
  for (const key of ['GEN-2', 'GEN-7', 'GEN-9']) assert.equal(itemHash(edited, key), itemHash(EXAMPLE, key))
  assert.equal(itemHash(EXAMPLE, 'GEN-99'), null)
})

test('a list item path splits back into its file and key', () => {
  assert.deepEqual(splitListPath(listPath('/repo/agent/todos/todo-list.md', 'GEN-4')), { file: '/repo/agent/todos/todo-list.md', key: 'GEN-4' })
  assert.deepEqual(splitListPath('/repo/a#b/todo-list.md#new-2'), { file: '/repo/a#b/todo-list.md', key: 'new-2' })
  assert.equal(splitListPath('/repo/agent/todos/GEN-4.md'), null)
})
