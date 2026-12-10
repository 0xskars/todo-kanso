import { mkdir, mkdtemp, readFile, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { afterEach, assert, mockHost, mountWorker, test, type TestWorker } from 'orca/testing'
import { listPath } from './listfile'
import type { Todo } from './model'
import type { Conflict, FolderStatuses } from './todofile'
import * as workerModule from './worker'

const LIST = `---
kanso: list
---

## Doing
- [ ] GEN-2 Ship dark mode !high #ui
  Follow the theme in every view.
  - [x] GEN-5 Theme tokens #ui

## Ready
- [ ] GEN-9 Rotate the token !high #security
- [ ] GEN-10 Water the plants
`

let worker: TestWorker | undefined
let dir: string | undefined
afterEach(async () => {
  await worker?.deactivate()
  worker = undefined
  if (dir) await rm(dir, { recursive: true, force: true })
  dir = undefined
})

const wait = (ms: number): Promise<unknown> => new Promise((resolve) => setTimeout(resolve, ms))

/** Waits for `done` to hold, at most 8 s: the real poller, as mountWorker has no fake clock. */
async function until(done: () => Promise<boolean> | boolean, why: string): Promise<void> {
  const deadline = Date.now() + 8000
  while (!(await done())) {
    if (Date.now() > deadline) assert.fail(`timed out: ${why}`)
    await wait(50)
  }
}

const todos = async (): Promise<Todo[]> => (await worker!.request('todos.list')) as Todo[]
const byRef = async (ref: string): Promise<Todo | undefined> => (await todos()).find((t) => t.ref === ref)
const status = (project = 'gen'): FolderStatuses[string] => (worker!.host.data().storage['folders.status'] as FolderStatuses)[project]
const conflicts = (): Record<string, Conflict> => (worker!.host.data().storage['folders.conflicts'] as Record<string, Conflict> | undefined) ?? {}

/** A repo `project` whose `agent/todos/todo-list.md` holds `text`, connected to the project of that name; the list file's path. */
async function connected(text = LIST, project = 'gen'): Promise<string> {
  dir = await mkdtemp(`${tmpdir()}/kanso-test-`)
  const folder = `${dir}/${project}/agent/todos`
  await mkdir(folder, { recursive: true })
  await writeFile(`${folder}/todo-list.md`, text)
  const listing = {
    workspaces: [{ id: 'w0', kind: 'worktree', name: 'main', project, projectId: 'p0', path: `${dir}/${project}`, branch: 'main', hostId: 'local' }],
    truncated: false
  }
  worker = await mountWorker(workerModule, { host: mockHost({ results: { 'workspace.list': listing, 'editor.open': { opened: true } } }) })
  await worker.request('projects.add', { name: project })
  await worker.request('projects.connect', { name: project, folder: 'agent/todos' })
  return `${folder}/todo-list.md`
}

test('an outside edit is read without Refresh once the file is still; deleting a line removes its to-do', async () => {
  const file = await connected()
  await writeFile(file, LIST.replace('Ship dark mode', 'Ship the dark mode'))
  await until(async () => (await byRef('GEN-2'))?.title === 'Ship the dark mode', 'the edit is read')

  await writeFile(file, LIST.replace('Ship dark mode', 'Ship the dark mode').replace('- [ ] GEN-10 Water the plants\n', ''))
  await until(async () => !(await byRef('GEN-10')), 'the deleted line removes its to-do')
  assert.deepEqual((await todos()).map((t) => t.ref).sort(), ['GEN-2', 'GEN-5', 'GEN-9'])
  assert.equal((await readFile(file, 'utf8')).includes('GEN-10'), false)
  assert.deepEqual(worker!.refusals, [])
})

test('a file still being written is not read until it has been still', async () => {
  const file = await connected()
  const half = LIST.slice(0, LIST.indexOf('- [ ] GEN-10'))
  // Rewritten every 100 ms for 3 s: past at least one look at the folder.
  for (const end = Date.now() + 3000; Date.now() < end; ) {
    await writeFile(file, half)
    await wait(100)
    assert.ok(await byRef('GEN-10'), 'a half-written file is not read')
  }
  await writeFile(file, LIST.replace('Rotate the token', 'Rotate both tokens'))
  await until(async () => (await byRef('GEN-9'))?.title === 'Rotate both tokens', 'the finished file is read')
  assert.ok(await byRef('GEN-10'))
})

test("Kanso's own write does not make it read the file again; an outside one does", async () => {
  const file = await connected()
  await worker!.request('todos.update', { id: (await byRef('GEN-9'))!.id, priority: 'low' })
  await until(async () => (await readFile(file, 'utf8')).includes('GEN-9 Rotate the token !low'), 'the edit is written')
  await wait(300)
  const at = status().at
  await wait(3000)
  assert.equal(status().at, at, 'no read after its own write')

  await writeFile(file, (await readFile(file, 'utf8')).replace('Water the plants', 'Water the ferns'))
  await until(async () => (await byRef('GEN-10'))?.title === 'Water the ferns', 'an outside edit is read')
  assert.ok(status().at > at)
})

test('a malformed line with an address keeps its to-do and reports an error with its line and address until fixed', async () => {
  const file = await connected()
  await writeFile(file, LIST.replace('- [ ] GEN-9', '- [] GEN-9'))
  await until(() => (status()?.problems.length ?? 0) > 0, 'the problem is reported')
  const [problem] = status().problems
  assert.deepEqual([problem.file, problem.level, problem.line, problem.ref], ['todo-list.md', 'error', 11, 'GEN-9'])
  assert.ok(problem.error)
  assert.equal((await byRef('GEN-9'))?.title, 'Rotate the token')

  await writeFile(file, LIST.replace('Rotate the token', 'Rotate both tokens'))
  await until(() => status().problems.length === 0, 'the fix clears the problem')
  assert.equal((await byRef('GEN-9'))?.title, 'Rotate both tokens')
})

test('an outside edit and a Kanso edit of another field on a list item are both kept, no conflict', async () => {
  const file = await connected()
  const id = (await byRef('GEN-9'))!.id
  await writeFile(file, LIST.replace('Rotate the token', 'Rotate both tokens'))
  await worker!.request('todos.update', { id, priority: 'low' })
  await until(async () => (await readFile(file, 'utf8')).includes('- [ ] GEN-9 Rotate both tokens !low #security\n'), 'both are in the file')
  assert.equal(id in conflicts(), false)
  assert.deepEqual([(await byRef('GEN-9'))?.title, (await byRef('GEN-9'))?.priority], ['Rotate both tokens', 'low'])
})

test('a Kanso edit and an outside edit to the same field are a conflict: the file wins, mine or file resolves it', async () => {
  const file = await connected()
  const id = (await byRef('GEN-9'))!.id
  await writeFile(file, LIST.replace('Rotate the token', 'Rotate both tokens'))
  await worker!.request('todos.update', { id, title: 'Rotate the tokens' })
  await until(() => id in conflicts(), 'the conflict is recorded')
  assert.deepEqual([conflicts()[id].file, conflicts()[id].mine.title, conflicts()[id].fields], [listPath(file, 'GEN-9'), 'Rotate the tokens', ['title']])
  await until(async () => (await byRef('GEN-9'))?.title === 'Rotate both tokens', 'the file wins')

  await worker!.request('todos.resolveConflict', { id, use: 'mine' })
  await until(async () => (await readFile(file, 'utf8')).includes('- [ ] GEN-9 Rotate the tokens !high #security\n'), 'mine is written')
  assert.equal(id in conflicts(), false)
  assert.equal((await byRef('GEN-9'))?.title, 'Rotate the tokens')

  await writeFile(file, (await readFile(file, 'utf8')).replace('Rotate the tokens', 'Rotate every token'))
  await worker!.request('todos.update', { id, title: 'Rotate all tokens' })
  await until(() => id in conflicts(), 'the second conflict is recorded')
  await until(async () => (await byRef('GEN-9'))?.title === 'Rotate every token', 'the file wins again')
  const kept = await readFile(file, 'utf8')
  await worker!.request('todos.resolveConflict', { id, use: 'file' })
  assert.equal(id in conflicts(), false)
  await wait(600)
  assert.equal(await readFile(file, 'utf8'), kept, 'the file stays as written outside')
  assert.equal((await byRef('GEN-9'))?.title, 'Rotate every token')
  await assert.rejects(worker!.request('todos.resolveConflict', { id, use: 'file' }))
})

test('Use mine applies only the fields edited in Kanso: a title changed in the file meanwhile stays', async () => {
  const head = '---\nkanso: list\n---\n\n'
  const file = await connected(`${head}- [ ] EEL-1 Fix login on Safari !high\n`, 'eel')
  const id = (await byRef('EEL-1'))!.id
  await writeFile(file, `${head}- [ ] EEL-1 Fix login on Safari 17 !med\n`)
  await worker!.request('todos.update', { id, priority: 'low' })
  await until(() => id in conflicts(), 'the conflict is recorded')
  assert.deepEqual(conflicts()[id].fields, ['priority'])
  await until(async () => (await byRef('EEL-1'))?.title === 'Fix login on Safari 17', 'the file wins')
  assert.equal((await byRef('EEL-1'))?.priority, 'med')
  await worker!.request('todos.resolveConflict', { id, use: 'mine' })
  await until(async () => (await readFile(file, 'utf8')) === `${head}- [ ] EEL-1 Fix login on Safari 17 !low\n`, 'only the priority is written over the file')
  assert.deepEqual([(await byRef('EEL-1'))?.title, (await byRef('EEL-1'))?.priority], ['Fix login on Safari 17', 'low'])
})

test('a warning on a line Kanso just addressed names its new address', async () => {
  const file = await connected()
  await writeFile(file, `${LIST}- [ ] Check docs !urgent\n`)
  await until(() => status()?.problems.some((p) => p.ref === 'GEN-11') ?? false, 'the warning names GEN-11')
  assert.match(await readFile(file, 'utf8'), /\n- \[ \] GEN-11 Check docs !urgent\n$/)
  assert.deepEqual(
    status().problems.map((p) => [p.file, p.level, p.line, p.ref]),
    [['todo-list.md', 'warning', 13, 'GEN-11']]
  )
})

test('files.open opens a connected folder file in the editor', async () => {
  await connected()
  assert.deepEqual(await worker!.request('files.open', { project: 'gen', file: 'todo-list.md' }), { opened: true })
  assert.deepEqual(worker!.host.callsOf('editor.open'), [{ workspaceId: 'w0', path: 'agent/todos/todo-list.md' }])
  await assert.rejects(worker!.request('files.open', { project: 'gen', file: '../todo-list.md' }))
  await assert.rejects(worker!.request('files.open', { project: 'gen', file: 'missing.md' }))
  assert.equal(worker!.host.callsOf('editor.open').length, 1)
})
