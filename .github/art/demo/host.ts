// A stand-in for Orca's frame API with neutral demo data; the page's hash picks the theme and the stored view state.
import { version as current } from '../../../orca-plugin.json'
import type { Note, NotesUi } from '../../../src/notes'
import type { Project } from '../../../src/projects'
import type { Todo } from '../../../src/model'

type Seed = { theme?: 'light' | 'dark'; ui?: Record<string, unknown>; notesUi?: Partial<NotesUi>; offers?: boolean; live?: boolean; update?: string }
const seed: Seed = location.hash.length > 1 ? JSON.parse(decodeURIComponent(location.hash.slice(1))) : {}
document.documentElement.classList.add(seed.theme === 'dark' ? 'dark' : 'light')

const now = Date.now()
const min = 60_000
const day = 24 * 60 * min

let order = 0
function todo(ref: string, title: string, status: Todo['status'], fields: Partial<Todo> = {}): Todo {
  const createdAt = now - (12 - order) * day
  return {
    id: ref.toLowerCase(),
    ref,
    title,
    status,
    priority: null,
    tags: [],
    description: '',
    notes: '',
    links: [],
    sessions: [],
    project: { WEB: 'Web', API: 'API', DOC: 'Docs' }[ref.split('-')[0]] ?? null,
    parentId: null,
    order: order++,
    createdAt,
    updatedAt: createdAt,
    doneAt: status === 'done' ? createdAt + day : null,
    ...fields
  }
}

const todos: Todo[] = [
  todo('WEB-1', 'Work around router.push after Back', 'backlog', { priority: 'high', tags: ['bug'], links: ['https://github.com/vercel/next.js/issues/102645'] }),
  todo('WEB-2', 'Ship dark mode', 'doing', {
    priority: 'high',
    tags: ['ui'],
    description: 'Follow the Orca theme in every view.\n\n- [x] Check contrast in light mode\n- [ ] Screenshot both themes',
    sessions: [{ workspaceId: 'ws-web', workspace: 'web', branch: 'feat/login', agent: 'claude', terminalId: 'term-claude', sessionId: 'session-claude', state: 'working', at: now - 4 * min }]
  }),
  todo('WEB-3', 'Fix flaky integration tests', 'ready', { priority: 'med', tags: ['ci'], links: ['https://github.com/tailwindlabs/tailwindcss/pull/20752'] }),
  todo('WEB-4', 'Set up preview deploys', 'done', { tags: ['ci'] }),
  todo('API-1', 'Rate-limit public endpoints', 'review', { priority: 'med', tags: ['security'] }),
  todo('API-2', 'Pin Vitest until the spy fix lands', 'ready', { priority: 'low', tags: ['ci'], links: ['https://github.com/vitest-dev/vitest/issues/12188'] }),
  todo('API-3', 'Retry webhooks with backoff', 'backlog', { priority: 'med', tags: ['backend'] }),
  todo('API-4', 'Migrate to Postgres 17', 'done', { tags: ['backend'] }),
  todo('DOC-1', 'Write the getting-started guide', 'ready', { priority: 'med', tags: ['docs'] }),
  todo('DOC-2', 'Add search to the docs', 'backlog', { tags: ['docs'] }),
  todo('WEB-5', 'Theme tokens', 'done', { tags: ['ui'], parentId: 'web-2', createdAt: now - 6 * day, doneAt: now - 5 * day }),
  todo('WEB-6', 'Board and cards', 'done', { tags: ['ui'], parentId: 'web-2', createdAt: now - 5 * day, doneAt: now - 3 * day }),
  todo('WEB-7', 'Details drawer', 'doing', {
    tags: ['ui'],
    parentId: 'web-2',
    createdAt: now - 4 * day,
    sessions: [{ workspaceId: 'ws-web', workspace: 'web', branch: 'feat/login', agent: 'claude', terminalId: 'term-claude', sessionId: 'session-claude', state: 'working', at: now - 2 * min }]
  })
]

const projects: Project[] = [
  { name: 'Web', color: 'teal', repo: 'acme/web', folder: 'agent/todos', createdAt: now - 30 * day },
  { name: 'API', color: 'yellow', repo: 'acme/api', folder: '.kanso/todos', createdAt: now - 30 * day },
  { name: 'Docs', color: 'green', repo: null, folder: null, createdAt: now - 30 * day },
  { name: 'Mobile', color: 'blue', repo: null, folder: null, createdAt: now - 2 * day }
]

const note = (id: string, title: string, body: string, ago: number): Note => ({ id, title, body, source: null, createdAt: now - ago, updatedAt: now - ago })
const notes: Note[] = [
  note('release', 'Release checklist', '# Release checklist\n\n- [x] Bump the version\n- [x] Update the changelog\n- [ ] Tag the release\n\n```sh\ngit tag v0.3.0 && git push --tags\n```', 2 * 60 * min),
  note('api-ideas', 'API ideas', '# API ideas\n\n- Cursor pagination for list endpoints\n- ETags on reads', day),
  note('meeting', 'Meeting notes', '# Meeting notes\n\n- Docs search before the next release', day + 3 * 60 * min)
]

const storage: Record<string, unknown> = {
  todos,
  projects,
  notes,
  tagColors: {},
  refs: { prefixes: { web: 'WEB', api: 'API', docs: 'DOC', mobile: 'MOB' }, next: { WEB: 8, API: 3, DOC: 2 } },
  'folders.status': {
    web: {
      state: 'ok',
      files: 9,
      problems: seed.live
        ? [
            { file: 'todo-list.md', error: 'looks like a to-do but is not read; write `- [ ] ` (or `- [x] `) then the title', level: 'error', line: 12, ref: 'WEB-8' },
            { file: 'todo-list.md', error: '`!urgent` is not a priority; priority is !high, !med or !low', level: 'warning', line: 7, ref: 'WEB-3' }
          ]
        : [
            { file: 'TODO.md', error: 'holds 7 tasks; add "kanso: list" to its front matter to read it as a list, or split it into files', tasks: 7 },
            { file: 'old-plan.md', error: 'missing frontmatter: add a --- block with a title' },
            { file: 'notes/ideas.md', error: 'unknown status "someday": use backlog, ready, doing, review or done' }
          ],
      at: now - 5 * min
    },
    api: { state: 'ok', files: 4, problems: [], at: now - 5 * min }
  },
  ...(seed.live && {
    'folders.conflicts': {
      'web-3': {
        file: '/Users/demo/code/web/agent/todos/todo-list.md#WEB-3',
        mine: { id: 'web-3', ref: 'WEB-3', parent: null, title: 'Fix flaky integration tests', status: 'doing', priority: 'high', tags: ['ci'], links: [], description: '', notes: '', createdAt: now - 3 * day, updatedAt: now - min, doneAt: null },
        fields: ['status', 'priority'],
        at: now - min
      }
    }
  }),
  ui: { filter: 'active', appearance: 'auto', scope: 'all', layout: 'list', tabLayout: 'board', agent: 'claude', ...seed.ui },
  notesUi: { split: 0.35, collapsed: false, selected: null, ...seed.notesUi }
}
const settings: Record<string, unknown> = { 'notes.enabled': true, 'storage.mode': 'orca' }

const requests: Record<string, unknown> = {
  'workspaces.list': {
    workspaces: [
      { id: 'ws-web', name: 'web', branch: 'feat/login', project: 'acme/web' },
      { id: 'ws-api', name: 'api', branch: 'main', project: 'acme/api' },
      { id: 'ws-docs', name: 'docs', branch: 'main', project: 'acme/docs' }
    ],
    focused: 'ws-web'
  },
  'sessions.recent': [],
  'agents.running': [
    { terminalId: 'term-claude', agent: 'claude', title: 'Ship dark mode', state: 'working', workspace: 'web', branch: 'feat/login' },
    { terminalId: 'term-codex', agent: 'codex', title: null, state: 'done', workspace: 'api', branch: 'main' }
  ]
}

const info = (name: string) => {
  const p = projects.find((r) => r.name.toLowerCase() === name.toLowerCase())
  return p && { ...p, open: 0, total: 0, sync: null }
}
// What connecting Web reads: 12 to-dos, a checklist that can be read as a list, and 2 files to convert.
const read = {
  added: 12,
  updated: 0,
  removed: 0,
  errors: [
    { file: 'TODO.md', error: 'holds 7 tasks; add "kanso: list" to its front matter to read it as a list, or split it into files', tasks: 7 },
    ...['docs/plan.md', 'notes/ideas.md'].map((file) => ({ file, error: 'missing frontmatter: add a --- block with a title' }))
  ]
}
// Repos declaring their folder in .kanso/config.json, until connected or dismissed; only scenes that ask show them.
let offers = seed.offers === true ? [
  { repo: 'acme/api', folder: 'agent/todos', project: 'API', source: 'config' },
  { repo: 'acme/docs', folder: 'agent/todos', project: 'Docs', source: 'config' }
] : []
let defaultFolder: string | null = 'agent/todos'
// Synthetic answers for Check for updates, by the scene's `update`; without one, the check never answers (Checking…).
const [major, minor] = current.split('.')
const UPDATES: Record<string, unknown> = {
  current: { state: 'current', current, latest: current },
  newer: { state: 'newer', current, latest: `${major}.${Number(minor) + 1}.0` },
  ahead: { state: 'ahead', current, latest: '0.5.1' },
  offline: { state: 'failed', current, reason: 'offline' },
  'rate-limited': { state: 'failed', current, reason: 'rate-limited', retryAt: new Date(now).setHours(14, 5, 0, 0) }
}
/** What the demo did that leaves it: update checks asked, and pages opened. */
const demo = { checks: 0, opened: [] as string[] }
Object.assign(globalThis, { demo })
const replies: Record<string, (input: Record<string, unknown>) => unknown> = {
  'projects.folders': async () => {
    await new Promise((r) => setTimeout(r, 1500))
    return {
      repo: 'acme/web',
      root: '/Users/demo/code/web',
      suggestions: [
        { path: 'agent/todos', files: 4, todos: 12, kanso: 12, convert: 0, lists: 1 },
        { path: 'todo', files: 1, todos: 12, kanso: 0, convert: 0, lists: 1 },
        { path: 'docs/tasks', files: 8, todos: 5, kanso: 0, convert: 3 },
        { path: '.kanso/todos', files: 0, todos: 0, kanso: 0, convert: 0 }
      ],
      truncated: false
    }
  },
  'projects.connect': ({ name }) => ({ project: info(String(name)), read, written: 0 }),
  'projects.setup': ({ name }) => ({ project: info(String(name)), read, written: 0, sent: true }),
  'todos.openFile': () => ({ opened: true }),
  // To-dos in Web live in its folder, named after their titles; WEB-3 is an item of its list file.
  'todos.get': ({ id }) => {
    const t = todos.find((x) => x.id === id)
    if (!t) return null
    if (t.id === 'web-3') return { ...t, file: '/Users/demo/code/web/agent/todos/todo-list.md', list: true }
    const slug = t.title.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '')
    return t.project === 'Web' ? { ...t, file: `/Users/demo/code/web/agent/todos/${slug}.md` } : t
  },
  'projects.disconnect': ({ name }) => info(String(name)),
  'projects.convert': () => ({ sent: true, files: 2 }),
  'folders.offers': () => ({ offers }),
  'folders.connectOffers': ({ repos }) => {
    const picked = offers.filter((o) => !Array.isArray(repos) || repos.includes(o.repo))
    offers = offers.filter((o) => !picked.includes(o))
    return { connected: picked.map((o) => info(o.project)) }
  },
  'folders.dismissOffer': ({ repo }) => void (offers = offers.filter((o) => o.repo !== repo)),
  'folders.default': () => ({ folder: defaultFolder }),
  'folders.setDefault': ({ folder }) => ({ folder: (defaultFolder = typeof folder === 'string' ? folder : null) }),
  'version.get': () => ({ version: current }),
  'version.check': async () => {
    demo.checks++
    const answer = seed.update ? UPDATES[seed.update] : undefined
    await new Promise((r) => (answer ? setTimeout(r, 900) : undefined))
    return answer
  }
}

const quiet = { dispose: () => undefined }
Object.assign(globalThis, {
  orca: {
    storage: {
      get: async (key: string) => structuredClone(storage[key] ?? null),
      set: async (key: string, value: unknown) => void (storage[key] = value),
      onDidChange: () => quiet
    },
    settings: {
      get: async (key: string) => settings[key],
      set: async (key: string, value: unknown) => void (settings[key] = value),
      onDidChange: () => quiet
    },
    plugin: { request: async (name: string, input: Record<string, unknown> = {}) => structuredClone(replies[name] ? await replies[name](input) : (requests[name] ?? null)) },
    // Orca names the focused workspace to each new subscriber: web, on its feature branch.
    on: (event: string, handler: (payload: unknown) => void) => {
      if (event === 'workspace.changed') setTimeout(() => handler({ context: { workspaceId: 'ws-web', branch: 'feat/login', displayName: 'web', terminals: [{ id: 'term-claude' }] } }))
      return quiet
    },
    shell: { openExternal: async (url: string) => (demo.opened.push(url), { opened: true }) },
    document: { get: async () => '' }
  }
})
