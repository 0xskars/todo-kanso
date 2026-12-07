import { assert, test } from 'orca/testing'
import { handoffText, parseQuickAdd, STATUSES, type Todo } from '../model'
import { parseTodoFile, serializeTodo } from '../todofile'
import { esc, unesc } from './html'
import { AGENT_BRIEF, GUIDE_SECTIONS, guideHtml, QUICK_ADD_EXAMPLES } from './guide'

const todo: Todo = {
  id: 'a1',
  ref: 'WEB-12',
  title: 'Fix login',
  status: 'ready',
  priority: 'high',
  tags: ['auth'],
  description: 'Done when Safari logs in.',
  notes: 'Asked Sam',
  links: ['https://github.com/acme/web/issues/7'],
  sessions: [],
  project: 'Web',
  order: 0,
  createdAt: 0,
  updatedAt: 0,
  doneAt: null,
  parentId: null
}

test('the Guide has its sections in order, with the back button and title', () => {
  const html = guideHtml('<div class="d-nav">nav</div>', null)
  assert.ok(html.startsWith('<div class="d-nav">nav</div>'))
  assert.match(html, /<h1 class="page-title">Guide<\/h1>/)
  const titles = [...html.matchAll(/<h2 class="guide-h"[^>]*>([^<]+)<\/h2>/g)].map((m) => m[1])
  assert.deepEqual(titles, ['Basics', 'Quick add', 'Keys and gestures', 'Working with agents', 'To-dos as files', 'Good practice', 'For your agent'])
  assert.deepEqual(GUIDE_SECTIONS.map((s) => s.title), titles)
  assert.ok(GUIDE_SECTIONS.find((s) => s.id === 'practice')!.items.length <= 6, 'good practice stays short')
  assert.ok(!/\{\w+\}/.test(html), 'every icon placeholder is filled')
})

test('the files section explains front matter and .kansoignore', () => {
  const ids = GUIDE_SECTIONS.map((s) => s.id)
  assert.equal(ids.indexOf('files'), ids.indexOf('agents') + 1)
  const html = guideHtml('', null)
  assert.match(html, /<section class="guide-sec" id="g-files"/)
  const files = GUIDE_SECTIONS.find((s) => s.id === 'files')!
  const text = [files.lead, ...files.items].join(' ')
  assert.ok(text.includes('front matter') && text.includes('`.kansoignore`'))
  const parsed = parseTodoFile(files.code!.join('\n') + '\n')
  assert.ok(typeof parsed === 'object' && parsed.title === 'Fix login on Safari', 'the example is a to-do file')
})

test('quick add examples parse as the Guide says', () => {
  assert.equal(QUICK_ADD_EXAMPLES.length, 2)
  const [first, second] = QUICK_ADD_EXAMPLES.map(parseQuickAdd)
  assert.deepEqual(first, { title: 'Fix login on Safari', priority: 'high', tags: ['auth'], links: [], project: 'web', parent: null })
  assert.deepEqual(second.links, ['https://github.com/acme/web/issues/42'])
  assert.equal(second.priority, 'low')
  const html = guideHtml('', null)
  for (const line of QUICK_ADD_EXAMPLES) assert.ok(html.includes(`<span class="gl">${esc(line)}</span>`), line)
})

test('the agent instructions match the hand-off and the file format', () => {
  const head = handoffText(todo).split('\n')[0]
  assert.equal(head, 'Todo Kanso to-do WEB-12: Fix login')
  assert.ok(AGENT_BRIEF.includes('`Todo Kanso to-do <ADDRESS>: <title>`'))
  for (const part of ['Notes:', 'Links:']) assert.ok(handoffText(todo).includes(part) && AGENT_BRIEF.includes(`\`${part}\``), part)
  assert.ok(handoffText(todo, '/r/.kanso/todos/WEB-12.md').includes('File: /r/.kanso/todos/WEB-12.md'))
  assert.ok(AGENT_BRIEF.includes('connected to a folder') && AGENT_BRIEF.includes('`<ADDRESS>.md`'), 'names the connected folder and the file names')
  assert.match(AGENT_BRIEF, /Files keep their names/)
  const keys = [...serializeTodo(todo).matchAll(/^([a-z]+):/gm)].map((m) => m[1])
  for (const key of keys) assert.ok(AGENT_BRIEF.includes(`\`${key}\``), `front matter ${key}`)
  assert.ok(AGENT_BRIEF.includes(`(${STATUSES.join(', ')})`), 'every status')
  const fence = /```md\n([\s\S]*?)```/.exec(AGENT_BRIEF)?.[1] ?? ''
  const added = parseTodoFile(fence)
  assert.ok(typeof added === 'object' && added.title === 'What needs doing', 'a title alone makes a to-do')
  assert.match(AGENT_BRIEF, /development loads only: `orca plugin dev request local\.todo-kanso /)
})

test('the instructions copy as written and show as monospace with a Copy button', () => {
  const html = guideHtml('', null)
  assert.match(html, /<button class="text-btn guide-copy copy-btn" type="button" data-action="copy-brief"/)
  const shown = [...html.matchAll(/<span class="gl(?: is-item)?">([^<]*)<\/span>/g)].map((m) => m[1])
  assert.ok(shown.map(unesc).join('\n').includes(AGENT_BRIEF.trimEnd().replace(/^$/gm, ' ')), 'every line shows')
  assert.match(guideHtml('', 'ok'), /guide-copy copy-btn is-copied/)
  assert.match(guideHtml('', 'failed'), /Copy failed/)
})

test('no long unbroken words: nothing pushes the narrow panel sideways', () => {
  const words = [AGENT_BRIEF, ...QUICK_ADD_EXAMPLES, ...GUIDE_SECTIONS.flatMap((s) => [s.lead ?? '', s.after ?? '', ...s.items])].join(' ').split(/\s+/)
  const long = words.filter((w) => w.length > 30)
  assert.deepEqual(long, [])
})
