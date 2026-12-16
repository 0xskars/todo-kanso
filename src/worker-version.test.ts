import { afterEach, assert, mockHost, mountWorker, test, type TestWorker } from 'orca/testing'
import { readFile } from 'node:fs/promises'
import { manifestVersion } from './version'
import * as workerModule from './worker'

let worker: TestWorker | undefined
const realFetch = globalThis.fetch
afterEach(async () => {
  globalThis.fetch = realFetch
  await worker?.deactivate()
})

const shipped = async (): Promise<string> => manifestVersion(await readFile('orca-plugin.json', 'utf8')) ?? 'unreadable'

const release = (tag: string) => ({ tag_name: tag, html_url: `https://github.com/0xskars/todo-kanso/releases/tag/${tag}`, draft: false, prerelease: false })

test('version.get answers the version of the shipped orca-plugin.json', async () => {
  worker = await mountWorker(workerModule, { host: mockHost() })
  assert.deepEqual(await worker.request('version.get'), { version: await shipped() })
  assert.deepEqual(worker.refusals, [])
})

test('version.check: clicks while a check runs share one request; the next click asks again', async () => {
  const current = await shipped()
  let calls = 0
  let answer: (r: Response) => void = () => undefined
  let asked: () => void = () => undefined
  const fetched = new Promise<void>((resolve) => (asked = resolve))
  globalThis.fetch = (() => {
    calls++
    asked()
    return new Promise<Response>((resolve) => (answer = resolve))
  }) as typeof fetch
  worker = await mountWorker(workerModule, { host: mockHost() })
  const clicks = [worker.request('version.check'), worker.request('version.check'), worker.request('version.check')]
  await fetched
  answer(new Response(JSON.stringify(release('v999.0.0'))))
  for (const result of await Promise.all(clicks)) assert.deepEqual(result, { state: 'newer', current, latest: '999.0.0' })
  assert.equal(calls, 1, 'one request for three clicks')

  globalThis.fetch = (async () => {
    calls++
    throw new TypeError('fetch failed')
  }) as typeof fetch
  assert.deepEqual(await worker.request('version.check'), { state: 'failed', current, reason: 'offline' })
  assert.equal(calls, 2)
  assert.deepEqual(worker.refusals, [])
})
