// Short per-project addresses such as `WEB-12`.
import { REF_PATTERN, type Todo } from './model'

export const REFS_KEY = 'refs'

/** Prefix of to-dos without a project. */
export const NO_PROJECT_PREFIX = 'K'

/**
 * `prefixes`: lower-case project → its prefix, kept even when the project empties; `next`: prefix → next number;
 * `retired`: prefixes of deleted projects, never given again, whose to-dos keep their refs without a project.
 */
export type RefState = { prefixes: Record<string, string>; next: Record<string, number>; retired?: string[] }

const PREFIX = /^[A-Z0-9]{2,4}$/

export function parseRefState(value: unknown): RefState {
  const r = typeof value === 'object' && value !== null && !Array.isArray(value) ? (value as Record<string, unknown>) : {}
  const record = <T>(v: unknown, ok: (x: unknown) => x is T): Record<string, T> =>
    typeof v === 'object' && v !== null && !Array.isArray(v) ? Object.fromEntries(Object.entries(v).filter(([, x]) => ok(x))) : {}
  const retired = Array.isArray(r.retired) ? [...new Set(r.retired.filter((x): x is string => typeof x === 'string' && PREFIX.test(x)))] : []
  return {
    prefixes: record(r.prefixes, (x): x is string => typeof x === 'string' && PREFIX.test(x)),
    next: record(r.next, (x): x is number => typeof x === 'number' && Number.isInteger(x) && x > 0),
    ...(retired.length ? { retired } : {})
  }
}

/** A renamed project keeps its prefix, so its future to-dos keep their series; a prefix left under the new name retires. */
export function renamePrefix(state: RefState, from: string, to: string): RefState {
  const [old, key] = [from.toLowerCase(), to.toLowerCase()]
  if (old === key || !(old in state.prefixes)) return state
  const { [old]: prefix, [key]: stale, ...prefixes } = state.prefixes
  const next = { ...state, prefixes: { ...prefixes, [key]: prefix } }
  return stale ? withRetired(next, stale) : next
}

/** A deleted project's prefix is never given again; its to-dos keep their refs. */
export function retirePrefix(state: RefState, project: string): RefState {
  const { [project.toLowerCase()]: prefix, ...prefixes } = state.prefixes
  return prefix ? withRetired({ ...state, prefixes }, prefix) : state
}

const withRetired = (state: RefState, prefix: string): RefState => ({
  ...state,
  retired: [...new Set([...(state.retired ?? []), prefix])]
})

export function parseRef(ref: string): { prefix: string; number: number } | null {
  const match = REF_PATTERN.exec(ref)
  return match ? { prefix: match[1], number: Number(match[2]) } : null
}

/** Prefixes to try for a project, best first, each 2–4 uppercase letters or digits. */
export function prefixCandidates(project: string): string[] {
  const words = project
    .normalize('NFKD')
    .replace(/([a-z0-9])([A-Z])/g, '$1 $2')
    .toUpperCase()
    .split(/[^A-Z0-9]+/)
    .filter(Boolean)
  const compact = words.join('') || 'PRJ'
  const initials = words.map((w) => w[0]).join('')
  const base = words.length > 1 && initials.length >= 2 ? initials.slice(0, 4) : compact.slice(0, 3)
  const numbered = Array.from({ length: 98 }, (_, i) => `${base.slice(0, i < 8 ? 3 : 2)}${i + 2}`)
  const all = [base, compact.slice(0, 3), compact.slice(0, 4), compact.slice(0, 2), ...numbered]
  return [...new Set(all)].filter((p) => p.length >= 2 && p.length <= 4)
}

/**
 * Gives every to-do a ref with its project's prefix: missing, foreign and duplicate refs get the
 * prefix's next number, oldest to-do first. Numbers are never reused. A to-do without a project
 * keeps a ref of a deleted project's (retired) prefix.
 */
export function withRefs(todos: readonly Todo[], state: RefState): { todos: Todo[]; state: RefState; changed: boolean } {
  const prefixes = { ...state.prefixes }
  const next = { ...state.next }
  const retired = new Set(state.retired)
  const prefixOf = (project: string | null): string => {
    if (!project) return NO_PROJECT_PREFIX
    const key = project.toLowerCase()
    const taken = new Set([...Object.values(prefixes), ...retired])
    prefixes[key] ??= prefixCandidates(project).find((p) => !taken.has(p)) ?? key
    return prefixes[key]
  }
  const keeps = (t: Todo, prefix: string): boolean => {
    const own = parseRef(t.ref)?.prefix
    return own === prefix || (t.project === null && own !== undefined && retired.has(own))
  }
  for (const t of todos) {
    const ref = parseRef(t.ref)
    if (ref) next[ref.prefix] = Math.max(next[ref.prefix] ?? 1, ref.number + 1)
  }
  const oldestFirst = todos.map((t, i) => ({ t, i })).sort((a, b) => a.t.createdAt - b.t.createdAt || a.i - b.i)
  const seen = new Set<string>()
  const refs = new Map<string, string>()
  for (const { t } of oldestFirst) {
    const prefix = prefixOf(t.project)
    if (keeps(t, prefix) && !seen.has(t.ref)) {
      seen.add(t.ref)
      continue
    }
    const number = next[prefix] ?? 1
    next[prefix] = number + 1
    refs.set(t.id, `${prefix}-${number}`)
    seen.add(`${prefix}-${number}`)
  }
  const out: RefState = { prefixes, next, ...(state.retired?.length ? { retired: state.retired } : {}) }
  const changed = refs.size > 0 || JSON.stringify(out) !== JSON.stringify(state)
  return {
    todos: refs.size ? todos.map((t) => (refs.has(t.id) ? { ...t, ref: refs.get(t.id)! } : t)) : [...todos],
    state: out,
    changed
  }
}

/** Case-insensitive. */
export const findByRef = (todos: readonly Todo[], ref: string): Todo | undefined =>
  todos.find((t) => t.ref && t.ref === ref.trim().toUpperCase())
