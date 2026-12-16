// The version this build ships and the one read-only check for a newer stable release on GitHub.

/** This plugin's own repository; a fork that keeps it still checks the original's releases. */
export const REPO = '0xskars/todo-kanso'
/** GitHub's latest release: never a draft or a pre-release. */
export const LATEST_API = `https://api.github.com/repos/${REPO}/releases/latest`
export const RELEASES_URL = `https://github.com/${REPO}/releases/latest`
/** Todo Kanso's page in Orca's plugin directory; its Open in Orca opens the plugin in Orca's Settings › Plugins. */
export const CATALOG_URL = 'https://orca.dev/plugins/0xskars/todo-kanso'
export const CHECK_TIMEOUT_MS = 8000
/** A release answer is a few KB; anything past this is not one. */
const MAX_ANSWER = 512 * 1024

export type Version = { text: string; core: [number, number, number]; pre: (number | string)[] }

const SEMVER =
  /^(0|[1-9]\d*)\.(0|[1-9]\d*)\.(0|[1-9]\d*)(?:-((?:0|[1-9]\d*|\d*[a-zA-Z-][0-9a-zA-Z-]*)(?:\.(?:0|[1-9]\d*|\d*[a-zA-Z-][0-9a-zA-Z-]*))*))?(?:\+[0-9a-zA-Z-]+(?:\.[0-9a-zA-Z-]+)*)?$/

/** A SemVer 2.0 version, `X.Y.Z[-pre][+build]`; `tag` also takes a leading `v`, as release tags have. */
export function parseVersion(value: unknown, tag = false): Version | null {
  if (typeof value !== 'string' || value.length > 128) return null
  const text = tag && /^v\d/.test(value) ? value.slice(1) : value
  const m = SEMVER.exec(text)
  if (!m) return null
  const core = [Number(m[1]), Number(m[2]), Number(m[3])] as [number, number, number]
  if (!core.every(Number.isSafeInteger)) return null
  const pre = m[4] ? m[4].split('.').map((id) => (/^\d+$/.test(id) ? Number(id) : id)) : []
  if (pre.some((id) => typeof id === 'number' && !Number.isSafeInteger(id))) return null
  return { text, core, pre }
}

/** SemVer precedence: below 0, 0 or above 0; build metadata does not count. */
export function compareVersions(a: Version, b: Version): number {
  for (let i = 0; i < 3; i++) if (a.core[i] !== b.core[i]) return a.core[i] - b.core[i]
  // A pre-release is below its release.
  if (!a.pre.length || !b.pre.length) return b.pre.length - a.pre.length
  for (let i = 0; i < Math.min(a.pre.length, b.pre.length); i++) {
    const x = a.pre[i]
    const y = b.pre[i]
    if (x === y) continue
    // Numeric identifiers are below alphanumeric ones.
    if (typeof x === 'number' && typeof y === 'number') return x - y
    if (typeof x === 'number') return -1
    if (typeof y === 'number') return 1
    return x < y ? -1 : 1
  }
  return a.pre.length - b.pre.length
}

/** `version` of an orca-plugin.json's text, or null. */
export function manifestVersion(text: string): string | null {
  try {
    const manifest: unknown = JSON.parse(text)
    return typeof manifest === 'object' && manifest !== null && 'version' in manifest ? (parseVersion(manifest.version)?.text ?? null) : null
  } catch {
    return null
  }
}

export type CheckFailure = 'offline' | 'timeout' | 'rate-limited' | 'not-found' | 'malformed' | 'unstable' | 'http' | 'unavailable'
export type UpdateCheck =
  | { state: 'current' | 'newer' | 'ahead'; current: string; latest: string }
  | { state: 'failed'; current: string; reason: CheckFailure; retryAt?: number }

/** The release GitHub calls latest: its stable version, or why it cannot be used. */
export function releaseVersion(body: unknown): Version | 'malformed' | 'unstable' {
  if (typeof body !== 'object' || body === null || Array.isArray(body)) return 'malformed'
  const r = body as Record<string, unknown>
  if (typeof r.html_url !== 'string' || !r.html_url.startsWith(`https://github.com/${REPO}/releases/tag/`)) return 'malformed'
  if (typeof r.draft !== 'boolean' || typeof r.prerelease !== 'boolean') return 'malformed'
  const version = parseVersion(r.tag_name, true)
  if (!version) return 'malformed'
  return r.draft || r.prerelease || version.pre.length ? 'unstable' : version
}

/** Where `current` stands against the latest stable release. */
export function updateState(current: Version, latest: Version): 'current' | 'newer' | 'ahead' {
  const order = compareVersions(current, latest)
  return order < 0 ? 'newer' : order > 0 ? 'ahead' : 'current'
}

const FAILURE_REASONS: readonly CheckFailure[] = ['offline', 'timeout', 'rate-limited', 'not-found', 'malformed', 'unstable', 'http', 'unavailable']

/** The worker's `version.check` answer as the panel reads it; anything else is a check that could not run. */
export function parseUpdateCheck(value: unknown, current: string | null): UpdateCheck {
  const v = typeof value === 'object' && value !== null ? (value as Record<string, unknown>) : {}
  const installed = parseVersion(v.current)
  const mine = installed?.text ?? current ?? ''
  const latest = parseVersion(v.latest)
  if (installed && latest && !latest.pre.length) {
    const state = updateState(installed, latest)
    if (v.state === state) return { state, current: mine, latest: latest.text }
  }
  const reason = v.state === 'failed' && FAILURE_REASONS.includes(v.reason as CheckFailure) ? (v.reason as CheckFailure) : 'unavailable'
  const retryAt = reason === 'rate-limited' && typeof v.retryAt === 'number' && Number.isFinite(v.retryAt) ? v.retryAt : undefined
  return { state: 'failed', current: mine, reason, ...(retryAt ? { retryAt } : {}) }
}

type Fetch = (url: string, init: RequestInit) => Promise<Response>

/** Stop reading at the byte limit, even when GitHub sends a compressed or chunked answer. */
async function releaseText(answer: Response): Promise<string | null> {
  const reader = answer.body?.getReader()
  if (!reader) return null
  const decoder = new TextDecoder()
  let bytes = 0
  let text = ''
  for (;;) {
    const { value, done } = await reader.read()
    if (done) return text + decoder.decode()
    bytes += value.byteLength
    if (bytes > MAX_ANSWER) {
      await reader.cancel()
      return null
    }
    text += decoder.decode(value, { stream: true })
  }
}

/** One GET of the latest release, without credentials, cookies or anything about the person; every failure is an answer, never a throw. */
export async function checkLatest(current: string, options: { fetch: Fetch; timeoutMs?: number; now?: () => number }): Promise<UpdateCheck> {
  const failed = (reason: CheckFailure, retryAt?: number): UpdateCheck => ({ state: 'failed', current, reason, ...(retryAt ? { retryAt } : {}) })
  const mine = parseVersion(current)
  if (!mine) return failed('unavailable')
  const controller = new AbortController()
  let timedOut = false
  const timer = setTimeout(() => {
    timedOut = true
    controller.abort()
  }, options.timeoutMs ?? CHECK_TIMEOUT_MS)
  try {
    const answer = await options.fetch(LATEST_API, {
      method: 'GET',
      headers: { Accept: 'application/vnd.github+json', 'X-GitHub-Api-Version': '2022-11-28' },
      credentials: 'omit',
      redirect: 'manual',
      cache: 'no-store',
      signal: controller.signal
    })
    if (!answer.ok) controller.abort()
    if (answer.status === 404) return failed('not-found')
    if (answer.status === 403 || answer.status === 429) {
      const now = options.now?.() ?? Date.now()
      const retryAfter = Number(answer.headers.get('retry-after'))
      const reset = Number(answer.headers.get('x-ratelimit-reset'))
      const limited = answer.status === 429 || answer.headers.get('x-ratelimit-remaining') === '0' || retryAfter > 0
      if (!limited) return failed('http')
      return failed('rate-limited', retryAfter > 0 ? now + retryAfter * 1000 : reset > 0 ? reset * 1000 : undefined)
    }
    if (!answer.ok) return failed('http')
    const text = await releaseText(answer)
    if (!text) return failed('malformed')
    let body: unknown
    try {
      body = JSON.parse(text)
    } catch {
      return failed('malformed')
    }
    const latest = releaseVersion(body)
    if (typeof latest === 'string') return failed(latest)
    return { state: updateState(mine, latest), current, latest: latest.text }
  } catch {
    return failed(timedOut ? 'timeout' : 'offline')
  } finally {
    clearTimeout(timer)
  }
}
