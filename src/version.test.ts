import { assert, test } from 'orca/testing'
import { readFile } from 'node:fs/promises'
import { checkLatest, compareVersions, LATEST_API, manifestVersion, parseUpdateCheck, parseVersion, releaseVersion, type Version } from './version'

const v = (text: string): Version => {
  const parsed = parseVersion(text, true)
  if (!parsed) throw new Error(`not a version: ${text}`)
  return parsed
}

test('versions: SemVer 2.0 only; a tag may start with v', () => {
  assert.deepEqual(parseVersion('0.5.1'), { text: '0.5.1', core: [0, 5, 1], pre: [] })
  assert.deepEqual(parseVersion('v1.2.3-rc.1+build.7', true), { text: '1.2.3-rc.1+build.7', core: [1, 2, 3], pre: ['rc', 1] })
  for (const bad of ['v0.5.1', '0.5', '01.2.3', '1.2.3-', '1.2.3-01', '1.2.3+', ' 1.2.3', '1.2.3 ', 'latest', '', '9007199254740993.0.0', 42, null]) {
    assert.equal(parseVersion(bad), null, String(bad))
  }
  assert.equal(parseVersion('vv1.2.3', true), null)
  assert.equal(parseVersion(`1.2.3-${'a'.repeat(130)}`), null, 'too long')
})

test('versions: SemVer precedence, pre-releases below their release, build ignored', () => {
  const chain = ['1.0.0-alpha', '1.0.0-alpha.1', '1.0.0-alpha.beta', '1.0.0-beta', '1.0.0-beta.2', '1.0.0-beta.11', '1.0.0-rc.1', '1.0.0', '1.0.1', '1.1.0', '1.10.0', '2.0.0']
  for (let i = 0; i < chain.length - 1; i++) {
    assert.ok(compareVersions(v(chain[i]), v(chain[i + 1])) < 0, `${chain[i]} < ${chain[i + 1]}`)
    assert.ok(compareVersions(v(chain[i + 1]), v(chain[i])) > 0, `${chain[i + 1]} > ${chain[i]}`)
  }
  assert.equal(compareVersions(v('1.0.0+a'), v('v1.0.0+b')), 0)
  assert.ok(compareVersions(v('0.10.0'), v('0.9.9')) > 0, 'numeric, not text')
})

test('the shipped manifest has a version, and it is the one read', async () => {
  const text = await readFile('orca-plugin.json', 'utf8')
  const version = manifestVersion(text)
  assert.ok(version && parseVersion(version))
  assert.equal(version, JSON.parse(text).version)
  assert.equal(manifestVersion('{"version":"v1.0.0"}'), null)
  assert.equal(manifestVersion('{"version":1}'), null)
  assert.equal(manifestVersion('not json'), null)
  assert.equal(manifestVersion('null'), null)
})

const release = (tag: string, fields: Record<string, unknown> = {}) => ({
  tag_name: tag,
  html_url: `https://github.com/0xskars/todo-kanso/releases/tag/${tag}`,
  draft: false,
  prerelease: false,
  ...fields
})

test('a release counts only when it is a stable release of this repository', () => {
  assert.equal((releaseVersion(release('v0.6.0')) as Version).text, '0.6.0')
  assert.equal(releaseVersion(release('v0.6.0-beta.1')), 'unstable')
  assert.equal(releaseVersion(release('v0.6.0', { prerelease: true })), 'unstable')
  assert.equal(releaseVersion(release('v0.6.0', { draft: true })), 'unstable')
  assert.equal(releaseVersion(release('v0.6.0', { draft: undefined })), 'malformed')
  assert.equal(releaseVersion(release('v0.6.0', { prerelease: 'true' })), 'malformed')
  assert.equal(releaseVersion(release('nightly')), 'malformed')
  assert.equal(releaseVersion(release('v0.6.0', { html_url: 'https://github.com/someone/fork/releases/tag/v0.6.0' })), 'malformed')
  assert.equal(releaseVersion(release('v0.6.0', { html_url: undefined })), 'malformed')
  for (const body of [null, [], 'v0.6.0', {}]) assert.equal(releaseVersion(body), 'malformed')
})

type Call = { url: string; init: RequestInit }
/** A stand-in fetch that answers `status` with `body`, and records each call. */
function answering(status: number, body: unknown, headers: Record<string, string> = {}) {
  const calls: Call[] = []
  const fetch = async (url: string, init: RequestInit): Promise<Response> => {
    calls.push({ url, init })
    return new Response(typeof body === 'string' ? body : JSON.stringify(body), { status, headers })
  }
  return { calls, fetch }
}

test('check: current, newer and ahead against the latest stable release', async () => {
  const same = answering(200, release('v0.5.1'))
  assert.deepEqual(await checkLatest('0.5.1', same), { state: 'current', current: '0.5.1', latest: '0.5.1' })
  assert.deepEqual(await checkLatest('0.5.1', answering(200, release('v0.6.0'))), { state: 'newer', current: '0.5.1', latest: '0.6.0' })
  assert.deepEqual(await checkLatest('0.5.1', answering(200, release('v0.5.0'))), { state: 'ahead', current: '0.5.1', latest: '0.5.0' })
  // A pre-release build of the next version is ahead of the last release, and behind its own release.
  assert.deepEqual(await checkLatest('0.6.0-beta.1', answering(200, release('v0.5.1'))), { state: 'ahead', current: '0.6.0-beta.1', latest: '0.5.1' })
  assert.deepEqual(await checkLatest('0.6.0-beta.1', answering(200, release('v0.6.0'))), { state: 'newer', current: '0.6.0-beta.1', latest: '0.6.0' })

  // One plain GET of the public API: no credentials, no token, nothing about the person.
  assert.equal(same.calls.length, 1)
  const [{ url, init }] = same.calls
  assert.equal(url, LATEST_API)
  assert.equal(url, 'https://api.github.com/repos/0xskars/todo-kanso/releases/latest')
  assert.equal(init.method, 'GET')
  assert.equal(init.credentials, 'omit')
  assert.equal(init.redirect, 'manual')
  assert.equal(init.body, undefined)
  assert.deepEqual(Object.keys(init.headers as Record<string, string>).sort(), ['Accept', 'X-GitHub-Api-Version'])
})

test('check: a pre-release, malformed or oversized answer is a failure, not an update', async () => {
  assert.deepEqual(await checkLatest('0.5.1', answering(200, release('v0.7.0-rc.1'))), { state: 'failed', current: '0.5.1', reason: 'unstable' })
  assert.deepEqual(await checkLatest('0.5.1', answering(200, '<html>oops</html>')), { state: 'failed', current: '0.5.1', reason: 'malformed' })
  assert.deepEqual(await checkLatest('0.5.1', answering(200, release('version-two'))), { state: 'failed', current: '0.5.1', reason: 'malformed' })
  assert.deepEqual(await checkLatest('0.5.1', answering(200, { ...release('v0.6.0'), body: 'é'.repeat(300 * 1024) })), { state: 'failed', current: '0.5.1', reason: 'malformed' })
  assert.deepEqual(await checkLatest('0.5.1', answering(301, '')), { state: 'failed', current: '0.5.1', reason: 'http' })
  assert.deepEqual(await checkLatest('0.5.1', answering(404, { message: 'Not Found' })), { state: 'failed', current: '0.5.1', reason: 'not-found' })
  assert.deepEqual(await checkLatest('0.5.1', answering(500, 'boom')), { state: 'failed', current: '0.5.1', reason: 'http' })
  assert.deepEqual(await checkLatest('0.5.1', answering(403, { message: 'Forbidden' }, { 'x-ratelimit-remaining': '12' })), { state: 'failed', current: '0.5.1', reason: 'http' })
  // A build whose own version cannot be read never asks.
  const unread = answering(200, release('v0.6.0'))
  assert.deepEqual(await checkLatest('dev', unread), { state: 'failed', current: 'dev', reason: 'unavailable' })
  assert.equal(unread.calls.length, 0)
})

test('check: rate limits say when to try again', async () => {
  const reset = 1_800_000_000
  assert.deepEqual(await checkLatest('0.5.1', answering(403, { message: 'API rate limit exceeded' }, { 'x-ratelimit-remaining': '0', 'x-ratelimit-reset': String(reset) })), {
    state: 'failed',
    current: '0.5.1',
    reason: 'rate-limited',
    retryAt: reset * 1000
  })
  assert.deepEqual(await checkLatest('0.5.1', { ...answering(429, '', { 'retry-after': '60' }), now: () => 1000 }), { state: 'failed', current: '0.5.1', reason: 'rate-limited', retryAt: 61_000 })
  assert.deepEqual(await checkLatest('0.5.1', answering(429, '')), { state: 'failed', current: '0.5.1', reason: 'rate-limited' })
})

test('check: offline and a GitHub that never answers fail within the timeout', async () => {
  const offline = async (): Promise<Response> => {
    throw new TypeError('fetch failed')
  }
  assert.deepEqual(await checkLatest('0.5.1', { fetch: offline }), { state: 'failed', current: '0.5.1', reason: 'offline' })
  let aborted = false
  const hanging = (_url: string, init: RequestInit): Promise<Response> =>
    new Promise((_resolve, reject) =>
      init.signal?.addEventListener('abort', () => {
        aborted = true
        reject(new DOMException('aborted', 'AbortError'))
      })
    )
  // A real 30 ms timer: the timeout is checkLatest's own clock, which the test kit cannot fake.
  const started = Date.now()
  assert.deepEqual(await checkLatest('0.5.1', { fetch: hanging, timeoutMs: 30 }), { state: 'failed', current: '0.5.1', reason: 'timeout' })
  assert.ok(aborted, 'the request is aborted')
  assert.ok(Date.now() - started < 2000)
})

test('the panel reads only a well-formed check; anything else could not run', () => {
  assert.deepEqual(parseUpdateCheck({ state: 'newer', current: '0.5.1', latest: '0.6.0' }, null), { state: 'newer', current: '0.5.1', latest: '0.6.0' })
  assert.deepEqual(parseUpdateCheck({ state: 'failed', current: '0.5.1', reason: 'rate-limited', retryAt: 5 }, null), { state: 'failed', current: '0.5.1', reason: 'rate-limited', retryAt: 5 })
  assert.deepEqual(parseUpdateCheck({ state: 'failed', current: '0.5.1', reason: 'offline', retryAt: 5 }, null), { state: 'failed', current: '0.5.1', reason: 'offline' })
  assert.deepEqual(parseUpdateCheck({ state: 'newer', current: '0.5.1', latest: '<b>9</b>' }, '0.5.1'), { state: 'failed', current: '0.5.1', reason: 'unavailable' })
  for (const latest of ['0.5.0', '0.5.1', '0.6.0-rc.1']) {
    assert.deepEqual(parseUpdateCheck({ state: 'newer', current: '0.5.1', latest }, null), { state: 'failed', current: '0.5.1', reason: 'unavailable' })
  }
  assert.deepEqual(parseUpdateCheck({ state: 'failed', reason: 'nope' }, '0.5.1'), { state: 'failed', current: '0.5.1', reason: 'unavailable' })
  assert.deepEqual(parseUpdateCheck(null, null), { state: 'failed', current: '', reason: 'unavailable' })
})
