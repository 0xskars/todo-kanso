// File storage, pure side: one to-do as `.kanso/todos/<REF>.md` in its project's repo, and what to write, read and delete.
import { canonicalProject, edgeOrder, isStatus, normalizeLink, parentOf, parentProblem, REF_PATTERN, type Priority, type Todo } from './model'

export const TODO_DIR = '.kanso/todos'

/** Storage key of the files last written or read, by absolute path. */
export const FILES_KEY = 'files'

/** `orca` keeps .kanso/todos files out; `files` writes them. */
export const MODE_SETTING = 'storage.mode'

/** What a file holds; agent sessions, project and order stay in Orca. `parent` is the parent's address; `extra`: front-matter lines Kanso does not know, verbatim. */
export type FileTodo = Pick<
  Todo,
  'id' | 'ref' | 'title' | 'status' | 'priority' | 'tags' | 'links' | 'description' | 'notes' | 'createdAt' | 'updatedAt' | 'doneAt'
> & { parent?: string | null; extra?: string }

/** `todo` as its file holds it: with its parent's address. */
export const fileView = (todos: readonly Todo[], todo: Todo): Todo & { parent: string | null } => ({
  ...todo,
  parent: parentOf(todos, todo)?.ref || null
})

/** A file as last synced: its to-do, content hash, lower-case project and the unknown front-matter lines to write back. */
export type SyncRecord = { id: string; hash: string; project: string; extra?: string }
export type Synced = Record<string, SyncRecord>

/** Storage key of each connected project's folder status, by lower-case project. */
export const FOLDER_STATUS_KEY = 'folders.status'
/** Storage key set once `storage.mode` and old file records became connected folders. */
export const MIGRATED_KEY = 'folders.migrated'

/** `ok`; `no-repo`: no local checkout open in Orca; `no-folder`: a folder that held synced files is gone (writes pause). `problems[].file` is relative to the folder. */
export type FolderStatus = { state: 'ok' | 'no-repo' | 'no-folder'; files: number; problems: { file: string; error: string }[]; at: number }
export type FolderStatuses = Record<string, FolderStatus>

export function parseFolderStatuses(value: unknown): FolderStatuses {
  if (typeof value !== 'object' || value === null || Array.isArray(value)) return {}
  return Object.fromEntries(
    Object.entries(value).flatMap(([key, v]): [string, FolderStatus][] => {
      const r = typeof v === 'object' && v !== null ? (v as Record<string, unknown>) : null
      if (!r || (r.state !== 'ok' && r.state !== 'no-repo' && r.state !== 'no-folder')) return []
      const problems = Array.isArray(r.problems)
        ? r.problems.flatMap((p): FolderStatus['problems'] => {
            const q = typeof p === 'object' && p !== null ? (p as Record<string, unknown>) : null
            return q && typeof q.file === 'string' && typeof q.error === 'string' ? [{ file: q.file, error: q.error }] : []
          })
        : []
      const files = typeof r.files === 'number' && Number.isFinite(r.files) ? r.files : 0
      const at = typeof r.at === 'number' && Number.isFinite(r.at) ? r.at : 0
      return [[key.toLowerCase(), { state: r.state, files, problems, at }]]
    })
  )
}

export const todoPath = (folder: string, ref: string): string => `${folder.replace(/[\\/]+$/, '')}/${TODO_DIR}/${ref}.md`
export const todoDir = (folder: string): string => `${folder.replace(/[\\/]+$/, '')}/${TODO_DIR}`

const NOTES_HEADING = /^## Notes[ \t]*$/

const plain = (s: string, flow: boolean): boolean =>
  s !== '' &&
  s === s.trim() &&
  /^[\p{L}\p{N}]/u.test(s) &&
  !/: |:$| #|["\n\r\t]/.test(s) &&
  !(flow && /[,[\]{}]/.test(s)) &&
  !/^(null|true|false|yes|no|on|off|none)$/i.test(s) &&
  !/^[+-]?(\d|\.\d)/.test(s)

const scalar = (s: string, flow = false): string => (plain(s, flow) ? s : JSON.stringify(s))
const iso = (ms: number | null): string => (ms === null ? '' : new Date(ms).toISOString())
const trimBlock = (s: string): string => s.replace(/^(?:[ \t]*\n)+/, '').trimEnd()
const line = (key: string, value: string): string => (value ? `${key}: ${value}` : `${key}:`)

export function serializeTodo(todo: FileTodo): string {
  const front = [
    line('id', scalar(todo.id)),
    line('ref', todo.ref),
    ...(todo.parent ? [line('parent', todo.parent)] : []),
    line('title', scalar(todo.title)),
    line('status', todo.status),
    line('priority', todo.priority ?? ''),
    line('labels', `[${todo.tags.map((t) => scalar(t, true)).join(', ')}]`),
    todo.links.length ? ['links:', ...todo.links.map((l) => `  - ${scalar(l)}`)].join('\n') : 'links: []',
    line('created', iso(todo.createdAt)),
    line('updated', iso(todo.updatedAt)),
    line('completed', iso(todo.doneAt))
  ]
  const body = [trimBlock(todo.description), '## Notes', trimBlock(todo.notes)].filter(Boolean).join('\n\n')
  return `---\n${front.join('\n')}\n---\n\n${body}\n`
}

function readScalar(raw: string): string {
  const v = raw.trim()
  if (v.startsWith('"')) return JSON.parse(v) as string
  if (v.startsWith("'") && v.endsWith("'") && v.length > 1) return v.slice(1, -1).replace(/''/g, "'")
  return v
}

/** `[a, "b, c"]` → items. */
function readFlow(raw: string): string[] {
  const inner = raw.trim().slice(1, -1)
  const items: string[] = []
  let current = ''
  let quote: string | null = null
  for (let i = 0; i < inner.length; i++) {
    const ch = inner[i]
    if (quote) {
      current += ch
      if (ch === '\\' && quote === '"') current += inner[++i] ?? ''
      else if (ch === quote) quote = null
    } else if (ch === '"' || ch === "'") {
      quote = ch
      current += ch
    } else if (ch === ',') {
      items.push(current)
      current = ''
    } else current += ch
  }
  items.push(current)
  return items.map(readScalar).filter(Boolean)
}

const isNull = (v: string): boolean => v === '' || /^(null|~|none)$/i.test(v)

function readDate(raw: string | undefined, name: string): number | string | null {
  const v = raw === undefined ? '' : readScalar(raw)
  if (isNull(v)) return null
  const ms = Date.parse(v)
  return Number.isNaN(ms) ? `${name} is not a date: ${v}` : ms
}

/** A to-do from a file, or what is wrong with it; `id` and `ref` may be empty for a hand-written file. */
export function parseTodoFile(text: string): FileTodo | string {
  try {
    return readTodoFile(text)
  } catch {
    return 'a quoted value is not valid'
  }
}

function readTodoFile(text: string): FileTodo | string {
  const lines = text.replace(/\r\n?/g, '\n').split('\n')
  if (lines[0]?.trim() !== '---') return 'missing frontmatter: the file must start with a --- line'
  const end = lines.indexOf('---', 1)
  if (end === -1) return 'missing the --- line that closes the frontmatter'
  const values: Record<string, string> = {}
  const lists: Record<string, string[]> = {}
  let key: string | null = null
  for (const l of lines.slice(1, end)) {
    const item = /^\s+-\s+(.*)$/.exec(l) ?? (key && /^-\s+(.*)$/.exec(l))
    if (item && key) {
      ;(lists[key] ??= []).push(readScalar(item[1]))
      continue
    }
    const pair = /^([A-Za-z_][\w-]*)\s*:(.*)$/.exec(l)
    if (!pair) continue
    key = pair[1].toLowerCase()
    values[key] = pair[2].trim()
  }
  const list = (name: string): string[] => {
    const v = values[name] ?? ''
    return v.startsWith('[') ? readFlow(v) : (lists[name] ?? (isNull(v) ? [] : [readScalar(v)]))
  }
  const str = (name: string): string => readScalar(values[name] ?? '')
  const title = str('title')
  if (!title) return 'title is missing'
  const status = str('status') || 'ready'
  if (!isStatus(status)) return `status must be backlog, ready, doing, review or done, not ${status}`
  const level = str('priority').toLowerCase()
  const priority: Priority | null = isNull(level) ? null : level === 'medium' ? 'med' : (level as Priority)
  if (priority !== null && !['high', 'med', 'low'].includes(priority)) return `priority must be high, med, low or empty, not ${level}`
  const created = readDate(values.created, 'created')
  const updated = readDate(values.updated, 'updated')
  const completed = readDate(values.completed, 'completed')
  for (const d of [created, updated, completed]) if (typeof d === 'string') return d
  const ref = str('ref').toUpperCase()
  const parent = str('parent').toUpperCase()
  const body = lines.slice(end + 1)
  let split = -1
  for (let i = body.length - 1; i >= 0 && split === -1; i--) if (NOTES_HEADING.test(body[i])) split = i
  const tags = list('labels').map((t) => t.replace(/^#+/, '').trim().toLowerCase())
  const createdAt = (created as number | null) ?? 0
  const updatedAt = (updated as number | null) ?? createdAt
  return {
    id: str('id'),
    ref: REF_PATTERN.test(ref) ? ref : '',
    ...(isNull(parent) ? {} : { parent }),
    title,
    status,
    priority,
    tags: [...new Set(tags.filter(Boolean))],
    links: [...new Set(list('links').flatMap((l) => normalizeLink(l) ?? []))],
    description: trimBlock((split === -1 ? body : body.slice(0, split)).join('\n')),
    notes: split === -1 ? '' : trimBlock(body.slice(split + 1).join('\n')),
    createdAt,
    updatedAt,
    doneAt: status === 'done' ? ((completed as number | null) ?? updatedAt) : null
  }
}

/** FNV-1a of the file's content, `updated` left out so bumps alone don't count as changes. */
export function fileHash(todo: FileTodo): string {
  const text = serializeTodo({ ...todo, updatedAt: 0 })
  let hash = 0x811c9dc5
  for (let i = 0; i < text.length; i++) hash = Math.imul(hash ^ text.charCodeAt(i), 0x01000193) >>> 0
  return hash.toString(16).padStart(8, '0')
}

export function parseSynced(value: unknown): Synced {
  if (typeof value !== 'object' || value === null || Array.isArray(value)) return {}
  return Object.fromEntries(
    Object.entries(value).filter(([, r]) => {
      const rec = r as Partial<SyncRecord> | null
      return typeof rec?.id === 'string' && typeof rec.hash === 'string' && typeof rec.project === 'string'
    })
  ) as Synced
}

/** The folder for a project's files: its main checkout, else the worktree on main or master, else the first. */
export function pickFolder(candidates: readonly { path: string; branch: string | null; primary: boolean }[]): string | null {
  const pick =
    candidates.find((c) => c.primary) ?? candidates.find((c) => c.branch === 'main' || c.branch === 'master') ?? candidates[0]
  return pick?.path ?? null
}

/** Folders by lower-case project name. */
export type Folders = ReadonlyMap<string, { name: string; path: string }>

/** A local checkout of a workspace's repo (`project`, as `workspace.list` names it). */
export type Checkout = { project: string; path: string; branch: string | null; primary: boolean }

/**
 * Each project's folder: its linked repo, else the repo named like it (unless another project links that repo).
 * A repo no project claims stays under its own name, so Refresh can bring its files in.
 */
export function projectFolders(projects: readonly { name: string; repo: string | null }[], checkouts: readonly Checkout[]): Folders {
  const byRepo = new Map<string, Checkout[]>()
  for (const c of checkouts) byRepo.set(c.project.toLowerCase(), [...(byRepo.get(c.project.toLowerCase()) ?? []), c])
  const linked = new Set(projects.flatMap((p) => (p.repo ? [p.repo.toLowerCase()] : [])))
  const map = new Map<string, { name: string; path: string }>()
  const claimed = new Set<string>()
  for (const p of projects) {
    const repo = p.repo?.toLowerCase() ?? (linked.has(p.name.toLowerCase()) ? null : p.name.toLowerCase())
    if (!repo) continue
    claimed.add(repo)
    const path = pickFolder(byRepo.get(repo) ?? [])
    if (path) map.set(p.name.toLowerCase(), { name: p.name, path })
  }
  for (const [repo, list] of byRepo) {
    const path = claimed.has(repo) || map.has(repo) ? null : pickFolder(list)
    if (path) map.set(repo, { name: list[0].project, path })
  }
  return map
}

/**
 * Files to write (changed since last written) and to delete: the to-do is gone, moved to another
 * project, or its ref or folder changed. Files of a project that is only unmapped for now stay.
 */
export function planWrites(
  todos: readonly Todo[],
  folders: Folders,
  synced: Synced
): { write: { path: string; todo: Todo; text: string; record: SyncRecord }[]; remove: string[] } {
  const desired = new Map<string, Todo & { parent: string | null }>()
  for (const t of todos) {
    const folder = t.project && t.ref ? folders.get(t.project.toLowerCase()) : undefined
    if (folder) desired.set(todoPath(folder.path, t.ref), fileView(todos, t))
  }
  const write = [...desired].flatMap(([path, todo]) => {
    const hash = fileHash(todo)
    const rec = synced[path]
    if (rec?.id === todo.id && rec.hash === hash) return []
    return [{ path, todo, text: serializeTodo(todo), record: { id: todo.id, hash, project: todo.project!.toLowerCase() } }]
  })
  const byId = new Map(todos.map((t) => [t.id, t]))
  const remove = Object.entries(synced)
    .filter(([path, rec]) => {
      if (desired.has(path)) return false
      const todo = byId.get(rec.id)
      return !todo || todo.project?.toLowerCase() !== rec.project || folders.has(rec.project)
    })
    .map(([path]) => path)
  return { write, remove }
}

/**
 * Whether to overwrite `existing` with `todo`: not when it holds another to-do (Refresh imports
 * it), nor when it changed since last synced and its `updated` is newer.
 */
export function shouldWrite(existing: string | null, todo: FileTodo, rec: SyncRecord | undefined): boolean {
  if (existing === null) return true
  const parsed = parseTodoFile(existing)
  if (typeof parsed === 'string') return true
  if (parsed.id && parsed.id !== todo.id) return false
  const hash = fileHash(parsed)
  return hash === rec?.hash || hash === fileHash(todo) || parsed.updatedAt <= todo.updatedAt
}

export type RefreshSummary = { added: number; updated: number; removed: number; errors: { file: string; error: string }[] }

/**
 * Merges the files read from `dirs`: new ones become to-dos, changed ones update theirs (both
 * changed: newest `updated` wins), and synced files now missing remove their to-dos.
 */
export function mergeFiles(
  todos: readonly Todo[],
  files: readonly { path: string; project: string; text: string }[],
  dirs: readonly string[],
  synced: Synced,
  now: number,
  newId: () => string
): { todos: Todo[]; synced: Synced; summary: RefreshSummary } {
  let next = [...todos]
  const nextSynced = { ...synced }
  const summary: RefreshSummary = { added: 0, updated: 0, removed: 0, errors: [] }
  const seenIds = new Set<string>()
  /** Parent addresses to resolve once every file is in. */
  const parents: { id: string; file: string; ref: string | null }[] = []
  for (const file of files) {
    const parsed = parseTodoFile(file.text)
    if (typeof parsed === 'string') {
      summary.errors.push({ file: file.path, error: parsed })
      continue
    }
    const rec = synced[file.path]
    const id = parsed.id || rec?.id || newId()
    seenIds.add(id)
    const hash = fileHash(parsed)
    const project = canonicalProject(next, file.project)
    const record = { id, hash, project: project.toLowerCase() }
    const local = next.find((t) => t.id === id)
    const parentRef = parsed.parent ?? null
    if (!local) {
      parents.push({ id, file: file.path, ref: parentRef })
      const { parent: _new, ...fresh } = parsed
      next.push({
        ...fresh,
        id,
        sessions: [],
        project,
        parentId: null,
        order: edgeOrder(next, parsed.status, 'last'),
        createdAt: parsed.createdAt || now,
        updatedAt: parsed.updatedAt || now
      })
      nextSynced[file.path] = record
      summary.added++
      continue
    }
    const localHash = fileHash(fileView(next, local))
    const fileWins =
      hash !== localHash &&
      rec?.hash !== hash &&
      (rec?.hash === localHash || parsed.updatedAt >= local.updatedAt)
    if (hash === localHash || fileWins) nextSynced[file.path] = record
    if (!fileWins) continue
    parents.push({ id, file: file.path, ref: parentRef })
    const { parent: _changed, ...fields } = parsed
    const todo: Todo = {
      ...local,
      ...fields,
      id,
      ref: parsed.ref || local.ref,
      project,
      order: parsed.status === local.status ? local.order : edgeOrder(next, parsed.status, 'first', id),
      updatedAt: parsed.updatedAt > local.updatedAt ? parsed.updatedAt : now
    }
    next = next.map((t) => (t.id === id ? todo : t))
    summary.updated++
  }
  for (const p of parents) {
    const parent = p.ref ? next.find((t) => t.ref === p.ref) : undefined
    const problem = !p.ref ? null : parent ? parentProblem(next, p.id, parent.id) : 'no to-do has that address'
    if (problem) summary.errors.push({ file: p.file, error: `parent ${p.ref}: ${problem}` })
    const parentId = parent && !problem ? parent.id : null
    next = next.map((t) => (t.id === p.id && t.parentId !== parentId ? { ...t, parentId } : t))
  }
  const present = new Set(files.map((f) => f.path))
  for (const [path, rec] of Object.entries(synced)) {
    if (present.has(path) || !dirs.includes(path.slice(0, path.lastIndexOf('/')))) continue
    delete nextSynced[path]
    if (seenIds.has(rec.id)) continue
    const local = next.find((t) => t.id === rec.id)
    if (!local || local.project?.toLowerCase() !== rec.project) continue
    next = next.filter((t) => t.id !== rec.id)
    summary.removed++
  }
  return { todos: next, synced: nextSynced, summary }
}
