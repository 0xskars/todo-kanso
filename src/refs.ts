// Short per-project addresses such as `WEB-12`.
import { REF_PATTERN, type Todo } from './model'

export const REFS_KEY = 'refs'

/** Prefix of to-dos without a project. */
export const NO_PROJECT_PREFIX = 'K'

/** `prefixes`: lower-case project → its prefix, kept even when the project empties; `next`: prefix → next number. */
export type RefState = { prefixes: Record<string, string>; next: Record<string, number> }

export function parseRefState(value: unknown): RefState {
  const r = typeof value === 'object' && value !== null && !Array.isArray(value) ? (value as Record<string, unknown>) : {}
  const record = <T>(v: unknown, ok: (x: unknown) => x is T): Record<string, T> =>
    typeof v === 'object' && v !== null && !Array.isArray(v) ? Object.fromEntries(Object.entries(v).filter(([, x]) => ok(x))) : {}
  return {
    prefixes: record(r.prefixes, (x): x is string => typeof x === 'string' && /^[A-Z0-9]{2,4}$/.test(x)),
    next: record(r.next, (x): x is number => typeof x === 'number' && Number.isInteger(x) && x > 0)
  }
}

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
 * prefix's next number, oldest to-do first. Numbers are never reused.
 */
export function withRefs(todos: readonly Todo[], state: RefState): { todos: Todo[]; state: RefState; changed: boolean } {
  const prefixes = { ...state.prefixes }
  const next = { ...state.next }
  const prefixOf = (project: string | null): string => {
    if (!project) return NO_PROJECT_PREFIX
    const key = project.toLowerCase()
    const taken = new Set(Object.values(prefixes))
    prefixes[key] ??= prefixCandidates(project).find((p) => !taken.has(p)) ?? key
    return prefixes[key]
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
    if (parseRef(t.ref)?.prefix === prefix && !seen.has(t.ref)) {
      seen.add(t.ref)
      continue
    }
    const number = next[prefix] ?? 1
    next[prefix] = number + 1
    refs.set(t.id, `${prefix}-${number}`)
    seen.add(`${prefix}-${number}`)
  }
  const changed = refs.size > 0 || JSON.stringify({ prefixes, next }) !== JSON.stringify(state)
  return {
    todos: refs.size ? todos.map((t) => (refs.has(t.id) ? { ...t, ref: refs.get(t.id)! } : t)) : [...todos],
    state: { prefixes, next },
    changed
  }
}

/** Case-insensitive. */
export const findByRef = (todos: readonly Todo[], ref: string): Todo | undefined =>
  todos.find((t) => t.ref && t.ref === ref.trim().toUpperCase())
