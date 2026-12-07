// The list's only writer: panels, the board and AI agents all go through these requests.
import type { HostParams, HostResult } from 'orca/host'
import type { HostCallError, OrcaWorkerApi } from 'orca/worker'
import {
  addTodo,
  agentPrompt,
  applyAgentEvent,
  childrenOf,
  asPaste,
  handoffText,
  isStatus,
  isTagColor,
  linkSession,
  matchesScope,
  moveTodo,
  parentOf,
  parentProblem,
  parseQuickAdd,
  parsePatch,
  parseTagColors,
  parseTodos,
  scopesOf,
  sessionKey,
  statusBarText,
  STATUSES,
  STORAGE_KEY,
  TAG_COLORS,
  TAG_COLORS_KEY,
  unlinkSession,
  updateTodo,
  visibleTodos,
  type AgentState,
  type Filter,
  type PriorityFilter,
  type Scope,
  type Session,
  type TagColor,
  type Todo
} from './model'
import { makeNote, NOTE_MAX, NOTES_KEY, parseNotes, updateNote, type Note } from './notes'
import { findByRef, parseRefState, REFS_KEY, renamePrefix, retirePrefix, withRefs, type RefState } from './refs'
import {
  checkProjectName,
  findProject,
  parseProjects,
  projectInfos,
  projectRepos,
  PROJECTS_KEY,
  randomProjectColor,
  removeProject,
  renameTodos,
  repoOwner,
  syncProjects,
  type Project
} from './projects'
import { ensureFile, isMainCheckout, listMarkdown, readText, removeFile, writeAtomic } from './filesync'
import {
  FILES_KEY,
  mergeFiles,
  MODE_SETTING,
  parseSynced,
  planWrites,
  projectFolders,
  shouldWrite,
  todoDir,
  todoPath,
  type Folders,
  type RefreshSummary,
  type Synced
} from './todofile'

export const STATUS_ITEM = 'open-count'

const FILTERS: readonly string[] = ['active', 'backlog', 'done', 'all'] satisfies Filter[]
const PRIORITY_FILTERS: readonly string[] = ['any', 'high', 'med', 'low', 'none'] satisfies PriorityFilter[]

const invalid = (message: string): Error => Object.assign(new Error(message), { code: 'invalid_params' })

const fields = (input: unknown): Record<string, unknown> =>
  typeof input === 'object' && input !== null && !Array.isArray(input) ? (input as Record<string, unknown>) : {}

function idOf(input: unknown): string {
  const id = fields(input).id
  if (typeof id !== 'string' || !id) throw invalid('id must be a to-do id from todos.list')
  return id
}

function textOf(input: unknown, name: string, hint: string): string {
  const value = fields(input)[name]
  if (typeof value !== 'string' || !value.trim()) throw invalid(`${name} must be ${hint}`)
  return value.trim()
}

/** Rejects with the host's code and a message that says what failed and why. */
function hostFailed(what: string, error: unknown): Error {
  const code = (error as Partial<HostCallError>)?.code ?? 'action_failed'
  const reason = error instanceof Error ? error.message : String(error)
  const hint =
    code === 'capability_denied' || code === 'consent_required'
      ? ' Allow Todo Kanso its workspace and agent permissions in Orca, then try again.'
      : ''
  return Object.assign(new Error(`Could not ${what}: ${reason}.${hint}`), { code })
}

const host = <T>(what: string, call: Promise<T>): Promise<T> =>
  call.catch((error: unknown) => {
    throw hostFailed(what, error)
  })

/** The focused workspace's row, matched by name and branch when its ids differ. */
const focusedIn = <W extends { id: string; name: string; branch: string | null }>(
  list: readonly W[],
  context: HostResult<'workspace.readContext'>
): W | undefined =>
  list.find((w) => w.id === context?.workspaceId) ?? list.find((w) => w.name === context?.displayName && w.branch === context?.branch)

/** The large view's tab: an empty file the board editor opens by name (the manifest's `filenames`), the same path in every workspace. */
export const BOARD_FILE = '.kanso/To-dos'
/** Keeps that file, and itself, out of git; written once and never overwritten. */
const BOARD_IGNORE = '.kanso/.gitignore'
const BOARD_IGNORE_TEXT = '# Todo Kanso: the large view opens To-dos as a tab; it stays empty and out of git.\nTo-dos\n.gitignore\n'

const FILES_DEBOUNCE_MS = 300

/** Storage key of the flag set once the panel has asked whether to show the Guide. */
export const GUIDE_SEEN_KEY = 'guide.seen'

const newId = (): string => `${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 8)}`
const message = (error: unknown): string => (error instanceof Error ? error.message : String(error))

let stopFiles: (() => Promise<void>) | undefined

/** Writes pending files before the worker stops. */
export async function deactivate(): Promise<void> {
  await stopFiles?.()
}

export default function activate(orca: OrcaWorkerApi): void {
  let queue: Promise<unknown> = Promise.resolve()
  const load = async (): Promise<Todo[]> => parseTodos(await orca.storage.get(STORAGE_KEY))
  const loadProjects = async (): Promise<Project[]> => parseProjects(await orca.storage.get(PROJECTS_KEY))
  const loadRefs = async (): Promise<RefState> => parseRefState(await orca.storage.get(REFS_KEY))

  function serial<T>(fn: () => Promise<T>): Promise<T> {
    const run = queue.then(fn)
    queue = run.catch(() => undefined)
    return run
  }

  /** Stores the list with every to-do's ref and a record for each project it names, then queues its files; `projects` replaces the records. */
  const save = async (todos: Todo[], projects?: Project[]): Promise<Todo[]> => {
    const synced = syncProjects(todos, projects ?? (await loadProjects()))
    if (projects || synced.added) await orca.storage.set(PROJECTS_KEY, synced.projects)
    const refs = withRefs(synced.todos, await loadRefs())
    await orca.storage.set(STORAGE_KEY, refs.todos)
    if (refs.changed) await orca.storage.set(REFS_KEY, refs.state)
    scheduleFiles()
    return refs.todos
  }

  /** Runs `fn` on the stored list, queued behind other writes, and stores the result; a to-do result comes back with its ref. */
  const change = <T>(fn: (todos: Todo[]) => { todos: Todo[]; result: T }): Promise<T> =>
    serial(async () => {
      const { todos, result } = fn(await load())
      const saved = await save(todos)
      const id = typeof result === 'object' && result !== null && 'ref' in result && 'id' in result ? result.id : undefined
      return (saved.find((t) => t.id === id) ?? result) as T
    })

  orca.panels.handle('todos.list', async (input) => {
    const repos = projectRepos(await loadProjects())
    const { filter, priority, query, project, repo } = fields(input)
    const scope: Scope =
      typeof project === 'string' && project ? `project:${project}` : typeof repo === 'string' && repo ? `repo:${repo}` : 'all'
    return visibleTodos(
      (await load()).filter((t) => matchesScope(t, scope, repos)),
      typeof filter === 'string' && FILTERS.includes(filter) ? (filter as Filter) : 'all',
      typeof query === 'string' ? query : '',
      typeof priority === 'string' && PRIORITY_FILTERS.includes(priority) ? (priority as PriorityFilter) : 'any'
    )
  })

  // Every project, even one without to-dos; a project's linked repo counts among the repos.
  orca.panels.handle('todos.projects', async () => scopesOf(await load(), await loadProjects()))

  /** The project `name` in `input` names, or a refusal. */
  const projectIn = (projects: readonly Project[], input: unknown): Project => {
    const { name } = fields(input)
    if (typeof name !== 'string' || !name.trim()) throw invalid('name must be a project name from projects.list')
    const project = findProject(projects, name)
    if (!project) throw invalid(`no project named ${name.trim()}; see projects.list`)
    return project
  }
  const colorIn = (input: unknown): TagColor | undefined => {
    const { color } = fields(input)
    if (color === undefined) return undefined
    if (!isTagColor(color)) throw invalid(`color must be one of ${TAG_COLORS.join(', ')}`)
    return color
  }
  /** Undefined when absent; null unlinks. */
  const repoIn = (input: unknown, projects: readonly Project[], project?: Project): string | null | undefined => {
    const { repo } = fields(input)
    if (repo === undefined || repo === null) return repo
    if (typeof repo !== 'string' || !repo.trim()) throw invalid('repo must be a repository (`project`) from workspaces.list, or null')
    const owner = repoOwner(projects, repo.trim(), project)
    if (owner) throw invalid(`${repo.trim()} is already linked to ${owner.name}`)
    return repo.trim()
  }

  // By name, with open and total to-dos.
  orca.panels.handle('projects.list', () => serial(async () => projectInfos(await loadProjects(), await load())))

  orca.panels.handle('projects.add', (input) =>
    serial(async () => {
      const projects = await loadProjects()
      const checked = checkProjectName(projects, fields(input).name)
      if (typeof checked === 'string') throw invalid(checked)
      const project: Project = {
        name: checked.name,
        color: colorIn(input) ?? randomProjectColor(),
        repo: repoIn(input, projects) ?? null,
        folder: null,
        createdAt: Date.now()
      }
      await orca.storage.set(PROJECTS_KEY, [...projects, project])
      return { ...project, open: 0, total: 0, sync: null }
    })
  )

  /** The repo named like `name`, when one is open in Orca: a renamed project keeps the folder it was guessed. */
  const repoNamed = async (name: string): Promise<string | null> => {
    const list = await orca.host.call('workspace.list').catch(() => null)
    return list?.workspaces.find((w) => w.project?.toLowerCase() === name.toLowerCase())?.project ?? null
  }

  // A rename moves its to-dos and keeps their refs and the prefix; `repo: null` unlinks.
  orca.panels.handle('projects.update', (input) => {
    const { rename } = fields(input)
    if (rename !== undefined && typeof rename !== 'string') throw invalid('rename must be the new name')
    return serial(async () => {
      const projects = await loadProjects()
      const project = projectIn(projects, input)
      const color = colorIn(input)
      const repo = repoIn(input, projects, project)
      const checked = rename === undefined ? { name: project.name } : checkProjectName(projects, rename, project)
      if (typeof checked === 'string') throw invalid(checked.replace(/^name/, 'rename'))
      const renamed = checked.name !== project.name
      const moved = checked.name.toLowerCase() !== project.name.toLowerCase()
      const guessed = moved && repo === undefined && !project.repo && !repoOwner(projects, project.name, project) ? await repoNamed(project.name) : null
      const updated: Project = { ...project, name: checked.name, color: color ?? project.color, repo: repo === undefined ? (project.repo ?? guessed) : repo }
      const next = projects.map((p) => (p === project ? updated : p))
      if (!renamed) {
        await orca.storage.set(PROJECTS_KEY, next)
        return projectInfos([updated], await load())[0]
      }
      if (moved) await orca.storage.set(REFS_KEY, renamePrefix(await loadRefs(), project.name, checked.name))
      const todos = await save(renameTodos(await load(), project.name, checked.name), next)
      return projectInfos([updated], todos)[0]
    })
  })

  // Its to-dos move to No project and keep their refs; its prefix is not given again.
  orca.panels.handle('projects.remove', (input) =>
    serial(async () => {
      const projects = await loadProjects()
      const project = projectIn(projects, input)
      const removed = removeProject(await load(), projects, project)
      await orca.storage.set(REFS_KEY, retirePrefix(await loadRefs(), project.name))
      await save(removed.todos, removed.projects)
      return { removed: 1, moved: removed.moved }
    })
  )

  /** The to-do an id or address (any case) names. */
  const byIdOrRef = (todos: readonly Todo[], key: string): Todo | undefined =>
    todos.find((t) => t.id === key) ?? findByRef(todos, key)

  /** The parent `key` names for `childId`, or invalid_params saying why it cannot be. */
  const parentFor = (todos: readonly Todo[], childId: string, key: string): Todo => {
    const parent = byIdOrRef(todos, key)
    if (!parent) throw invalid(`parent: no to-do with id or address ${key}`)
    const problem = parentProblem(todos, childId, parent.id)
    if (problem) throw invalid(`parent: ${problem}`)
    return parent
  }

  orca.panels.handle('todos.add', (input) => {
    const { text, project, status, parent } = fields(input)
    if (typeof text !== 'string') throw invalid('text must be a string, such as "Fix login #auth !high +nova"')
    if (project !== undefined && project !== null && typeof project !== 'string') throw invalid('project must be a name or null')
    if (status !== undefined && !isStatus(status)) throw invalid(`status must be one of ${STATUSES.join(', ')}`)
    if (parent !== undefined && parent !== null && (typeof parent !== 'string' || !parent.trim())) {
      throw invalid('parent must be a to-do id or address, such as "WEB-12"')
    }
    return change((todos) => {
      const id = newId()
      const key = (typeof parent === 'string' ? parent.trim() : null) ?? parseQuickAdd(text).parent
      const parentTodo = key ? parentFor(todos, id, key) : null
      const todo = addTodo(todos, text, Date.now(), id, typeof project === 'string' ? project.trim() || null : null, status, parentTodo)
      if (!todo) throw invalid('text needs a title besides #tags, !priority, +project, ^parent and links')
      return { todos: [...todos, todo], result: todo }
    })
  })

  orca.panels.handle('todos.update', (input) => {
    const id = idOf(input)
    const patch = parsePatch(input)
    if (typeof patch === 'string') throw invalid(patch)
    const fieldsIn = fields(input)
    const parent = fieldsIn.parent
    if ('parent' in fieldsIn && parent !== null && (typeof parent !== 'string' || !parent.trim())) {
      throw invalid('parent must be a to-do id or address, such as "WEB-12", or null')
    }
    return change((todos) => {
      const now = Date.now()
      const updated = updateTodo(todos, id, patch, now)
      if (!updated) throw invalid(`no to-do with id ${id}`)
      if (!('parent' in fieldsIn)) return { todos: updated.todos, result: updated.todo }
      const parentId = typeof parent === 'string' ? parentFor(todos, id, parent.trim()).id : null
      if (parentId === updated.todo.parentId) return { todos: updated.todos, result: updated.todo }
      const todo: Todo = { ...updated.todo, parentId, updatedAt: now }
      return { todos: updated.todos.map((t) => (t.id === id ? todo : t)), result: todo }
    })
  })

  orca.panels.handle('todos.move', (input) => {
    const id = idOf(input)
    const { status, beforeId } = fields(input)
    if (status !== undefined && !isStatus(status)) throw invalid(`status must be one of ${STATUSES.join(', ')}`)
    if (beforeId !== undefined && beforeId !== null && typeof beforeId !== 'string') {
      throw invalid('beforeId must be a to-do id, or null for the end')
    }
    return change((todos) => {
      const current = todos.find((t) => t.id === id)
      if (!current) throw invalid(`no to-do with id ${id}`)
      const moved = moveTodo(todos, id, status ?? current.status, beforeId ?? null, Date.now())
      if (!moved) throw invalid(`no to-do with id ${id}`)
      return { todos: moved.todos, result: moved.todo }
    })
  })

  orca.panels.handle('todos.remove', (input) => {
    const id = idOf(input)
    return change((todos) => {
      if (!todos.some((t) => t.id === id)) throw invalid(`no to-do with id ${id}`)
      const kept = todos.filter((t) => t.id !== id).map((t) => (t.parentId === id ? { ...t, parentId: null } : t))
      return { todos: kept, result: { removed: 1 } }
    })
  })

  // Without `ids`, clears every done to-do.
  orca.panels.handle('todos.clearDone', (input) => {
    const { ids } = fields(input)
    if (ids !== undefined && (!Array.isArray(ids) || !ids.every((id) => typeof id === 'string'))) {
      throw invalid('ids must be a list of to-do ids')
    }
    const only = ids ? new Set<unknown>(ids) : null
    return change((todos) => {
      const kept = todos.filter((t) => t.status !== 'done' || (only !== null && !only.has(t.id)))
      return { todos: kept, result: { removed: todos.length - kept.length } }
    })
  })

  const workspaces = async (): Promise<{ id: string; name: string; branch: string | null; project: string | null }[]> => {
    const { workspaces } = await host('list workspaces', orca.host.call('workspace.list'))
    // A worktree's own name is its branch; its project names it apart from the project's other worktrees.
    return workspaces.map((w) => ({ id: w.id, name: w.project ?? w.name, branch: w.branch, project: w.project ?? null }))
  }

  const todoOf = async (id: string): Promise<Todo> => {
    const todo = (await load()).find((t) => t.id === id)
    if (!todo) throw invalid(`no to-do with id ${id}`)
    return todo
  }

  /** Links `session` to `id` through the write queue; a to-do removed meanwhile is refused. */
  const link = (id: string, session: Omit<Session, 'at'>): Promise<Todo> =>
    change((todos) => {
      const linked = linkSession(todos, id, session, Date.now())
      if (!linked) throw invalid(`no to-do with id ${id}`)
      return { todos: linked.todos, result: linked.todo }
    })

  // `focused` is the focused workspace's `workspace.list` id.
  orca.panels.handle('workspaces.list', async () => {
    const [list, context] = await Promise.all([
      workspaces(),
      orca.host.call('workspace.readContext').catch(() => null)
    ])
    return { workspaces: list, focused: focusedIn(list, context)?.id ?? null }
  })

  // The large view: the board editor in a tab of the focused workspace, on an empty `.kanso/To-dos` kept out of git.
  orca.panels.handle('board.open', async () => {
    const [{ workspaces: rows }, context] = await Promise.all([
      host('list workspaces', orca.host.call('workspace.list')),
      orca.host.call('workspace.readContext').catch(() => null)
    ])
    const w = focusedIn(rows.map((r) => ({ ...r, name: r.project ?? r.name })), context)
    if (!w) throw invalid('Open a workspace first: the large view opens as one of its tabs')
    if (w.hostId !== null && w.hostId !== 'local') throw invalid('The large view needs a workspace on this computer')
    const root = w.path.replace(/[\\/]+$/, '')
    await ensureFile(`${root}/${BOARD_IGNORE}`, BOARD_IGNORE_TEXT)
    await ensureFile(`${root}/${BOARD_FILE}`, '')
    return host('open the large view', orca.host.call('editor.open', { workspaceId: w.id, path: BOARD_FILE }))
  })

  orca.panels.handle('sessions.recent', async (input) => {
    const { workspaceId } = fields(input)
    if (workspaceId !== undefined && (typeof workspaceId !== 'string' || !workspaceId)) {
      throw invalid('workspaceId must be a workspace id from workspaces.list')
    }
    const { sessions } = await host(
      'list past agent sessions',
      orca.host.call('agent.listSessions', { ...(workspaceId ? { workspaceId } : {}), limit: 20 })
    )
    return sessions.map((s) => ({
      sessionId: s.sessionId,
      agent: s.agent,
      title: s.title,
      workspaceId: s.workspaceId,
      branch: s.branch,
      updatedAt: s.updatedAt,
      running: s.running
    }))
  })

  orca.panels.handle('todos.start', async (input) => {
    const id = idOf(input)
    const workspaceId = textOf(input, 'workspaceId', 'a workspace id from workspaces.list')
    const agent = textOf(input, 'agent', 'an agent name, such as "claude" or "codex"')
    const todo = await todoOf(id)
    const workspace = (await workspaces()).find((w) => w.id === workspaceId)
    if (!workspace) throw invalid(`no workspace with id ${workspaceId}; pick one from workspaces.list`)
    const { terminalId } = await host(
      `start ${agent} in ${workspace.name}`,
      orca.host.call('agent.launch', { workspaceId, agent, prompt: agentPrompt(todo) })
    )
    return link(id, { workspaceId, workspace: workspace.name, branch: workspace.branch, agent, terminalId, sessionId: null, state: 'working' })
  })

  // For an agent already running in Orca: it passes its ORCA_WORKSPACE_ID and ORCA_TERMINAL_HANDLE.
  orca.panels.handle('todos.claim', async (input) => {
    const id = idOf(input)
    const workspaceId = textOf(input, 'workspace', 'the ORCA_WORKSPACE_ID of the agent’s terminal')
    const terminalId = textOf(input, 'terminal', 'the ORCA_TERMINAL_HANDLE of the agent’s terminal')
    const { agent } = fields(input)
    if (agent !== undefined && agent !== null && typeof agent !== 'string') throw invalid('agent must be an agent name, such as "claude"')
    await todoOf(id)
    const list = await workspaces()
    type Running = { terminalId: string | null; agent: string | null; state: Session['state']; sessionId?: string | null }
    const agentsIn = (workspaceId: string): Promise<Running[]> =>
      orca.host.call('agents.list', { workspaceId }).then(
        (r) => r.agents,
        () => []
      )
    let workspace = list.find((w) => w.id === workspaceId)
    let running = workspace ? (await agentsIn(workspace.id)).find((a) => a.terminalId === terminalId) : undefined
    if (!workspace) {
      // The env id may not be a `workspace.list` id: find the workspace whose agents include this terminal.
      const found = await Promise.all(list.map(async (w) => ({ w, a: (await agentsIn(w.id)).find((a) => a.terminalId === terminalId) })))
      const hit = found.find((f) => f.a)
      workspace = hit?.w
      running = hit?.a
    }
    return link(id, {
      workspaceId: workspace?.id ?? workspaceId,
      workspace: workspace?.name ?? workspaceId,
      branch: workspace?.branch ?? null,
      agent: (typeof agent === 'string' && agent.trim()) || running?.agent || null,
      terminalId,
      sessionId: running?.sessionId ?? null,
      state: running?.state ?? 'working'
    })
  })

  orca.panels.handle('todos.linkSession', async (input) => {
    const id = idOf(input)
    const sessionId = textOf(input, 'sessionId', 'a session id from sessions.recent')
    await todoOf(id)
    const { sessions } = await host('list past agent sessions', orca.host.call('agent.listSessions', { limit: 200 }))
    const past = sessions.find((s) => s.sessionId === sessionId)
    if (!past) throw invalid(`no past session with id ${sessionId}; pick one from sessions.recent`)
    if (!past.workspaceId) throw invalid(`session ${sessionId} has no Orca workspace to resume it in`)
    const workspace = (await workspaces()).find((w) => w.id === past.workspaceId)
    return link(id, {
      workspaceId: past.workspaceId,
      workspace: workspace?.name ?? past.branch ?? past.workspaceId,
      branch: workspace?.branch ?? past.branch,
      agent: past.agent,
      terminalId: null,
      sessionId,
      state: null
    })
  })

  orca.panels.handle('todos.unlinkSession', (input) => {
    const id = idOf(input)
    const key = textOf(input, 'key', 'a session key from the to-do’s sessions')
    return change((todos) => {
      if (!todos.some((t) => t.id === id)) throw invalid(`no to-do with id ${id}`)
      const unlinked = unlinkSession(todos, id, key, Date.now())
      if (!unlinked) throw invalid(`to-do ${id} has no session ${key}`)
      return { todos: unlinked.todos, result: unlinked.todo }
    })
  })

  // Focuses the session's terminal, else resumes it by session id, else shows its workspace.
  orca.panels.handle('sessions.open', async (input) => {
    const id = idOf(input)
    const key = textOf(input, 'key', 'a session key from the to-do’s sessions')
    const session = (await todoOf(id)).sessions.find((s) => sessionKey(s) === key)
    if (!session) throw invalid(`to-do ${id} has no session ${key}`)
    if (session.terminalId) {
      const focus = await orca.host.call('terminal.focus', { terminalId: session.terminalId }).catch(() => ({ focused: false }))
      if (focus.focused) return { how: 'focused' }
    }
    if (session.sessionId && session.agent) {
      const resumed = await host(
        `resume the ${session.agent} session`,
        orca.host.call('agent.resume', {
          workspaceId: session.workspaceId,
          agent: session.agent as HostParams<'agent.resume'>['agent'],
          sessionId: session.sessionId
        })
      )
      await change((todos) => {
        const linked = linkSession(todos, id, { ...session, terminalId: resumed.terminalId }, Date.now())
        return linked ? { todos: linked.todos, result: null } : { todos, result: null }
      })
      await orca.host.call('terminal.focus', { terminalId: resumed.terminalId }).catch(() => undefined)
      return { how: 'resumed' }
    }
    await host(`open ${session.workspace}`, orca.host.call('workspace.open', { workspaceId: session.workspaceId }))
    return { how: 'workspace' }
  })

  orca.events.on('agent.status.changed', (event) =>
    serial(async () => {
      const next = applyAgentEvent(
        await load(),
        {
          terminalId: event.terminalId,
          sessionId: event.sessionId,
          state: event.mainAgent?.state ?? event.state,
          outcome: event.mainAgent?.outcome
        },
        Date.now()
      )
      if (next) await save(next)
    }).catch((error: unknown) => orca.log(`Could not record an agent status: ${error instanceof Error ? error.message : 'failed'}`))
  )

  orca.panels.handle('tags.colors', async () => parseTagColors(await orca.storage.get(TAG_COLORS_KEY)))

  orca.panels.handle('tags.setColor', (input) => {
    const { tag, color } = fields(input)
    const name = typeof tag === 'string' ? tag.replace(/^#+/, '').trim().toLowerCase() : ''
    if (!name) throw invalid('tag must be a tag name, such as "auth"')
    if (!isTagColor(color)) throw invalid(`color must be one of ${TAG_COLORS.join(', ')}`)
    return serial(async () => {
      const colors = { ...parseTagColors(await orca.storage.get(TAG_COLORS_KEY)), [name]: color }
      await orca.storage.set(TAG_COLORS_KEY, colors)
      return { tag: name, color }
    })
  })

  // File storage (`storage.mode` = files): each mapped project's to-dos as .kanso/todos/<REF>.md in its repo.
  const fileMode = async (): Promise<boolean> => (await orca.settings.get(MODE_SETTING)) === 'files'
  const loadSynced = async (): Promise<Synced> => parseSynced(await orca.storage.get(FILES_KEY))

  /** Each project's folder: its linked repo, else the repo named like it; a repo's main checkout first. */
  const folders = async (): Promise<Folders> => {
    const { workspaces } = await host('list workspaces', orca.host.call('workspace.list'))
    const local = workspaces.filter((w) => w.project && (w.hostId === null || w.hostId === 'local'))
    const checkouts = await Promise.all(
      local.map(async (w) => ({ project: w.project!, path: w.path, branch: w.branch, primary: await isMainCheckout(w.path) }))
    )
    return projectFolders(await loadProjects(), checkouts)
  }

  /** Writes changed files and deletes stale ones; a file changed outside and newer waits for Refresh. */
  const writeFiles = async (todos: readonly Todo[], synced: Synced, map: Folders): Promise<void> => {
    const plan = planWrites(todos, map, synced)
    const next = { ...synced }
    for (const w of plan.write) {
      try {
        if (!shouldWrite(await readText(w.path), w.todo, synced[w.path])) continue
        await writeAtomic(w.path, w.text)
        next[w.path] = w.record
      } catch (error) {
        orca.log(`Could not write ${w.path}: ${message(error)}`)
      }
    }
    for (const path of plan.remove) {
      try {
        await removeFile(path)
        delete next[path]
      } catch (error) {
        orca.log(`Could not delete ${path}: ${message(error)}`)
      }
    }
    await orca.storage.set(FILES_KEY, next)
  }

  const syncFiles = (): Promise<void> =>
    serial(async () => {
      if (await fileMode()) await writeFiles(await load(), await loadSynced(), await folders())
    }).catch((error: unknown) => orca.log(`Could not write the to-do files: ${message(error)}`))

  let filesTimer: number | undefined
  function scheduleFiles(): void {
    clearTimeout(filesTimer)
    filesTimer = setTimeout(() => {
      filesTimer = undefined
      void syncFiles()
    }, FILES_DEBOUNCE_MS)
  }
  stopFiles = async () => {
    if (filesTimer === undefined) return
    clearTimeout(filesTimer)
    filesTimer = undefined
    await syncFiles()
  }
  orca.settings.onDidChange(({ key }) => {
    if (key === MODE_SETTING) scheduleFiles()
  })

  /** Its file in file mode, when its project has a folder. */
  const fileOf = async (todo: Todo): Promise<string | undefined> => {
    if (!todo.project || !todo.ref || !(await fileMode())) return undefined
    const folder = (await folders().catch(() => null))?.get(todo.project.toLowerCase())
    return folder ? todoPath(folder.path, todo.ref) : undefined
  }

  /** Reads every mapped .kanso/todos folder into the list; the files win where they changed. */
  const refreshFiles = (): Promise<RefreshSummary> =>
    serial(async () => {
      if (!(await fileMode())) throw invalid('Refresh reads .kanso/todos files: set Storage to "files" in Todo Kanso’s settings first')
      const map = await folders()
      const files: { path: string; project: string; text: string }[] = []
      const dirs: string[] = []
      const errors: RefreshSummary['errors'] = []
      for (const folder of map.values()) {
        const dir = todoDir(folder.path)
        try {
          const names = await listMarkdown(dir)
          // A missing folder is skipped, never read as every file deleted.
          if (names === null) continue
          for (const name of names) {
            const text = await readText(`${dir}/${name}`)
            if (text !== null) files.push({ path: `${dir}/${name}`, project: folder.name, text })
          }
          dirs.push(dir)
        } catch (error) {
          errors.push({ file: dir, error: message(error) })
        }
      }
      const merged = mergeFiles(await load(), files, dirs, await loadSynced(), Date.now(), newId)
      await writeFiles(await save(merged.todos), merged.synced, map)
      return { ...merged.summary, errors: [...errors, ...merged.summary.errors] }
    })

  orca.panels.handle('todos.refresh', () => refreshFiles())
  orca.commands.register('kanso.refresh', async () => {
    const { added, updated, removed, errors } = await refreshFiles()
    const failed = errors.length ? `; ${errors.length} file(s) not read: ${errors.map((e) => `${e.file} (${e.error})`).join(', ')}` : ''
    return `Todo Kanso: ${added} added, ${updated} updated, ${removed} removed${failed}`
  })

  // `ref` such as "WEB-12" (any case) or `id`; `file` is its path in file mode.
  orca.panels.handle('todos.get', async (input) => {
    const { ref, id } = fields(input)
    if (typeof ref !== 'string' && typeof id !== 'string') throw invalid('pass ref (such as "WEB-12") or id')
    const todos = await load()
    const todo = typeof ref === 'string' ? findByRef(todos, ref) : todos.find((t) => t.id === id)
    if (!todo) throw invalid(typeof ref === 'string' ? `no to-do with ref ${ref}` : `no to-do with id ${id}`)
    const file = await fileOf(todo)
    const parent = parentOf(todos, todo)
    const family = {
      parent: parent ? { id: parent.id, ref: parent.ref, title: parent.title } : null,
      children: childrenOf(todos, todo.id).map((c) => ({ id: c.id, ref: c.ref, title: c.title, status: c.status }))
    }
    return file ? { ...todo, ...family, file } : { ...todo, ...family }
  })

  type Running = {
    terminalId: string
    agent: string | null
    title: string | null
    state: AgentState
    workspaceId: string
    workspace: string
    branch: string | null
    sessionId: string | null
  }
  /** Agents with a terminal in every workspace; a workspace that cannot be listed is skipped. */
  const runningAgents = async (): Promise<Running[]> => {
    const found = await Promise.all(
      (await workspaces()).map(async (w) => {
        const { agents } = await orca.host.call('agents.list', { workspaceId: w.id }).catch(() => ({ agents: [] }))
        return agents.flatMap((a): Running[] =>
          a.terminalId
            ? [{ terminalId: a.terminalId, agent: a.agent, title: a.title, state: a.state, workspaceId: w.id, workspace: w.name, branch: w.branch, sessionId: a.sessionId ?? null }]
            : []
        )
      })
    )
    return found.flat()
  }

  orca.panels.handle('agents.running', async () => (await runningAgents()).map(({ sessionId: _, ...agent }) => agent))

  // Pastes the hand-off into an agent already running in a terminal, submits it, then links that session.
  orca.panels.handle('todos.send', async (input) => {
    const id = idOf(input)
    const terminalId = textOf(input, 'terminalId', 'a terminal id from agents.running')
    const todo = await todoOf(id)
    const agent = (await runningAgents()).find((a) => a.terminalId === terminalId)
    if (!agent) throw invalid(`no agent runs in terminal ${terminalId}; pick one from agents.running`)
    const text = asPaste(handoffText(todo, await fileOf(todo), await load()))
    // Orca types only into the focused workspace's terminals, so another workspace's agent is shown first.
    const context = await orca.host.call('workspace.readContext').catch(() => null)
    if (!context?.terminals.some((t) => t.id === terminalId)) {
      await orca.host.call('terminal.focus', { terminalId }).catch(() => undefined)
    }
    const { accepted } = await host(
      `send the to-do to ${agent.agent ?? 'the agent'} in ${agent.workspace}`,
      orca.host.call('terminal.sendText', { terminalId, text, enter: true })
    )
    if (!accepted) throw Object.assign(new Error(`The terminal in ${agent.workspace} did not take the text`), { code: 'action_failed' })
    return link(id, {
      workspaceId: agent.workspaceId,
      workspace: agent.workspace,
      branch: agent.branch,
      agent: agent.agent,
      terminalId,
      sessionId: agent.sessionId,
      state: 'working'
    })
  })

  // Gives existing to-dos their refs, oldest first, and every project they name a record (the colour it showed).
  serial(async () => {
    const todos = await load()
    const synced = syncProjects(todos, await loadProjects())
    if (todos.some((t) => !t.ref) || synced.respelled) await save(todos)
    else if (synced.added) await orca.storage.set(PROJECTS_KEY, synced.projects)
  }).catch((error: unknown) => orca.log(`Could not give the to-dos their refs and projects: ${message(error)}`))

  const loadNotes = async (): Promise<Note[]> => parseNotes(await orca.storage.get(NOTES_KEY))
  const changeNotes = <T>(fn: (notes: Note[]) => { notes: Note[]; result: T }): Promise<T> =>
    serial(async () => {
      const { notes, result } = fn(await loadNotes())
      await orca.storage.set(NOTES_KEY, notes)
      return result
    })
  const noteId = (input: unknown): string => {
    const id = fields(input).id
    if (typeof id !== 'string' || !id) throw invalid('id must be a note id from notes.list')
    return id
  }
  const noteText = (input: unknown, name: 'title' | 'body', required: boolean): string | undefined => {
    const value = fields(input)[name]
    if (value === undefined && !required) return undefined
    if (typeof value !== 'string') throw invalid(`${name} must be a string${name === 'body' ? ' of markdown' : ''}`)
    if (value.length > NOTE_MAX) throw invalid(`${name} must be under ${NOTE_MAX} characters`)
    return value
  }

  // Newest first.
  orca.panels.handle('notes.list', () => loadNotes())

  orca.panels.handle('notes.add', (input) => {
    const body = noteText(input, 'body', true) ?? ''
    const title = noteText(input, 'title', false)
    const { source } = fields(input)
    if (source !== undefined && source !== null && typeof source !== 'string') throw invalid('source must be a file name or null')
    return changeNotes((notes) => {
      const id = `${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 8)}`
      const note = makeNote({ title, body, source: typeof source === 'string' ? source : null }, id, Date.now())
      return { notes: [note, ...notes], result: note }
    })
  })

  orca.panels.handle('notes.update', (input) => {
    const id = noteId(input)
    const title = noteText(input, 'title', false)
    const body = noteText(input, 'body', false)
    return changeNotes((notes) => {
      const current = notes.find((n) => n.id === id)
      if (!current) throw invalid(`no note with id ${id}`)
      const note = updateNote(current, { title, body }, Date.now())
      return { notes: notes.map((n) => (n.id === id ? note : n)), result: note }
    })
  })

  orca.panels.handle('notes.remove', (input) => {
    const id = noteId(input)
    return changeNotes((notes) => {
      if (!notes.some((n) => n.id === id)) throw invalid(`no note with id ${id}`)
      return { notes: notes.filter((n) => n.id !== id), result: { removed: 1 } }
    })
  })

  // Asked once by the panel: a fresh install (no to-dos, no notes) gets the Guide; an upgrade only gets the flag.
  orca.panels.handle('guide.firstRun', () =>
    serial(async () => {
      if ((await orca.storage.get(GUIDE_SEEN_KEY)) === true) return { show: false }
      const show = (await load()).length === 0 && (await loadNotes()).length === 0
      await orca.storage.set(GUIDE_SEEN_KEY, true)
      return { show }
    })
  )

  const refreshStatus = (): void => {
    load()
      .then((todos) => orca.host.call('statusBar.update', { id: STATUS_ITEM, ...statusBarText(todos), visible: true }))
      .catch((error: unknown) => orca.log(`Could not update the status bar item: ${error instanceof Error ? error.message : 'failed'}`))
  }
  orca.storage.onDidChange(({ key }) => {
    if (key === STORAGE_KEY) refreshStatus()
  })
  refreshStatus()
}
