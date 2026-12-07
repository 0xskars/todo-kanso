// Folder suggestions for Connect folder: which folders in a repo hold markdown to-dos.
import { isSkippedFile, parseTodoFile, TODO_DIR } from './todofile'

/** A folder Kanso offers: `files` .md read, `todos` that parse, `kanso` with an id and ref, `convert` = files - todos. `path` is repo-relative. */
export type FolderSuggestion = { path: string; files: number; todos: number; kanso: number; convert: number }

/** One scanned folder: repo-relative `path`, its `.md` names, and the texts read from some of them. */
export type DirSample = { path: string; md: string[]; samples: { name: string; text: string }[] }

/** How far the scan goes: dir depth, dirs listed, entries seen, `.md` read per dir and in total, largest file read. */
export const SCAN_LIMITS = { depth: 3, dirs: 400, entries: 5000, perDir: 12, reads: 80, maxBytes: 64 * 1024 }

const SKIPPED_DIRS = new Set(
  'node_modules dist build out target vendor Pods venv __pycache__ coverage'.split(' ')
)
const KEPT_DOT_DIRS = new Set(['.kanso', '.agent', '.agents'])

/** Directories the scan never enters: build output, dependencies, and dot-dirs other than `.kanso`, `.agent`, `.agents`. */
export const skipDir = (name: string): boolean => (name.startsWith('.') ? !KEPT_DOT_DIRS.has(name) : SKIPPED_DIRS.has(name))

const TODO_NAME = /^(todos?|tasks?|issues?|tickets?|backlog)$/i
const MAX_SUGGESTIONS = 8

const FRONT = /^---\r?\n/

/** Counts a file as a to-do only if it starts with front matter and parses, or, in a folder named like to-dos, if it parses leniently. */
function count(dir: DirSample): FolderSuggestion & { fronted: number; strict: number; read: number; named: boolean } {
  const md = dir.md.filter((name) => !isSkippedFile(name))
  const samples = dir.samples.filter((s) => !isSkippedFile(s.name))
  const named = TODO_NAME.test(dir.path.slice(dir.path.lastIndexOf('/') + 1))
  let todos = 0
  let strict = 0
  let kanso = 0
  let fronted = 0
  for (const s of samples) {
    const front = FRONT.test(s.text)
    if (front) fronted++
    if (!front && !named) continue
    const parsed = parseTodoFile(s.text, s.name)
    if (typeof parsed === 'string') continue
    todos++
    if (front) strict++
    if (parsed.id && parsed.ref) kanso++
  }
  return { path: dir.path, files: md.length, todos, kanso, convert: md.length - todos, fronted, strict, read: samples.length, named }
}

const empty = (path: string): FolderSuggestion => ({ path, files: 0, todos: 0, kanso: 0, convert: 0 })
const strip = ({ path, files, todos, kanso, convert }: FolderSuggestion): FolderSuggestion => ({ path, files, todos, kanso, convert })

/** Folders worth offering, best first: Kanso files, then mostly to-dos (front matter first), then `.kanso/todos`, then the rest; the current folder always stays. */
export function rankFolders(dirs: readonly DirSample[], current: string | null): FolderSuggestion[] {
  const counted = dirs.map(count)
  const candidates = counted.filter(
    (d) => d.todos > 0 || (d.named && d.files > 0) || (d.files >= 3 && d.read > 0 && d.fronted * 2 >= d.read)
  )
  return order(counted, candidates, current)
}

function order(
  counted: ReturnType<typeof count>[],
  candidates: ReturnType<typeof count>[],
  current: string | null
): FolderSuggestion[] {
  const kanso = candidates.filter((d) => d.kanso > 0).sort((a, b) => b.kanso - a.kanso)
  const mostly = candidates.filter((d) => d.kanso === 0 && d.files > 0 && d.todos / d.files >= 0.5).sort((a, b) => b.strict - a.strict || b.todos - a.todos)
  const home = counted.find((d) => d.path === TODO_DIR) ?? empty(TODO_DIR)
  const rest = candidates.filter((d) => !kanso.includes(d) && !mostly.includes(d)).sort((a, b) => b.files - a.files)
  const list: FolderSuggestion[] = []
  for (const d of [...kanso, ...mostly, home, ...rest]) if (!list.some((s) => s.path === d.path)) list.push(strip(d))
  const top = list.slice(0, MAX_SUGGESTIONS)
  if (current && !top.some((s) => s.path === current)) {
    const mine = list.find((s) => s.path === current) ?? strip(counted.find((d) => d.path === current) ?? empty(current))
    top.splice(MAX_SUGGESTIONS - 1, top.length, mine)
  }
  return top
}
