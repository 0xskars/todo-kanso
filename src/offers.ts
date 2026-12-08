// Repo-declared folders: a repo's `.kanso/config.json` (or the personal default folder) names where its to-dos live; Kanso offers to connect it.
import { PROJECT_MAX } from './model'
import { cleanFolder, cleanProjectName, findProject, isConnected, repoOwner, type Project } from './projects'

/** Repo-relative path of the committed config. */
export const CONFIG_FILE = '.kanso/config.json'
/** Storage key of the personal fallback folder, a folder name or null. */
export const DEFAULT_FOLDER_KEY = 'folders.default'
/** Storage key of the repo names whose offer was dismissed. */
export const DISMISSED_KEY = 'folders.dismissed'

export type OfferSource = 'config' | 'default'
export type Offer = { repo: string; folder: string; project: string; source: OfferSource }
/** An open local repo with the folder it declares (or the default gives it) and whether that folder exists. */
export type RepoFolder = { repo: string; folder: string; source: OfferSource; exists: boolean }

/** The folder `.kanso/config.json` declares (null when it declares none), or why it cannot be read. */
export function parseConfig(text: string): { todos: string | null } | { error: string } {
  let value: unknown
  try {
    value = JSON.parse(text)
  } catch {
    return { error: `${CONFIG_FILE} is not valid JSON` }
  }
  if (typeof value !== 'object' || value === null || Array.isArray(value)) return { error: `${CONFIG_FILE} must be an object, such as { "todos": "agent/todos" }` }
  const { todos } = value as Record<string, unknown>
  if (todos === undefined || todos === null) return { todos: null }
  const folder = cleanFolder(todos)
  return typeof folder === 'string' ? { todos: folder } : { error: `${CONFIG_FILE}: todos: ${folder.error}` }
}

/** The repo's folder: its config's, else the default when it has no config naming one; a config that does not parse declares nothing. */
export function declaredFolder(config: string | null, fallback: string | null): { folder: string; source: OfferSource } | null {
  const parsed = config === null ? { todos: null } : parseConfig(config)
  if ('error' in parsed) return null
  if (parsed.todos) return { folder: parsed.todos, source: 'config' }
  return fallback ? { folder: fallback, source: 'default' } : null
}

export const parseDefaultFolder = (value: unknown): string | null => {
  const folder = value === null || value === undefined ? null : cleanFolder(value)
  return typeof folder === 'string' ? folder : null
}

export const parseDismissed = (value: unknown): string[] =>
  Array.isArray(value) ? value.filter((v): v is string => typeof v === 'string' && v.trim() !== '').map((v) => v.trim()) : []

/** The project an offer connects: the one linked to `repo`, else an unlinked one named like it, else a new one named after the repo. */
export function offerProject(projects: readonly Project[], repo: string): string {
  const linked = repoOwner(projects, repo)
  if (linked) return linked.name
  const label = cleanProjectName(repo).slice(0, PROJECT_MAX)
  const named = findProject(projects, label)
  if (!named || !named.repo) return named?.name ?? label
  // The name is taken by a project linked elsewhere: number it.
  for (let n = 2; ; n++) {
    const name = `${label.slice(0, PROJECT_MAX - String(n).length - 1)} ${n}`
    if (!findProject(projects, name)) return name
  }
}

/** Repos whose folder exists, that no project is connected to and that were not dismissed, by repo name. */
export function decideOffers(repos: readonly RepoFolder[], projects: readonly Project[], dismissed: readonly string[]): Offer[] {
  const connected = new Set(projects.filter(isConnected).map((p) => p.repo.toLowerCase()))
  const hidden = new Set(dismissed.map((r) => r.toLowerCase()))
  return repos
    .filter((r) => r.exists && !connected.has(r.repo.toLowerCase()) && !hidden.has(r.repo.toLowerCase()))
    .map((r) => ({ repo: r.repo, folder: r.folder, project: offerProject(projects, r.repo), source: r.source }))
    .sort((a, b) => a.repo.localeCompare(b.repo))
}
