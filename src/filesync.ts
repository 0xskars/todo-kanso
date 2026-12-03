// File storage, Node side: reads, atomic writes and deletes under each repo's .kanso/todos.
import { mkdir, readdir, readFile, rename, rm, stat, writeFile } from 'node:fs/promises'

const missing = (error: unknown): boolean => (error as { code?: string } | null)?.code === 'ENOENT'

/** Null when the file does not exist. */
export async function readText(path: string): Promise<string | null> {
  try {
    return await readFile(path, 'utf8')
  } catch (error) {
    if (missing(error)) return null
    throw error
  }
}

/** Writes a temp file beside `path`, then renames it over, so readers never see half a file. */
export async function writeAtomic(path: string, text: string): Promise<void> {
  await mkdir(path.slice(0, path.lastIndexOf('/')), { recursive: true })
  const temp = `${path}.${Math.random().toString(36).slice(2, 8)}.tmp`
  await writeFile(temp, text)
  try {
    await rename(temp, path)
  } catch (error) {
    await rm(temp, { force: true })
    throw error
  }
}

/** Creates `path` holding `text` unless it exists; never overwrites. */
export async function ensureFile(path: string, text: string): Promise<void> {
  if ((await readText(path)) === null) await writeAtomic(path, text)
}

export const removeFile = (path: string): Promise<void> => rm(path, { force: true })

/** The `.md` files in `dir`, or null when it does not exist. */
export async function listMarkdown(dir: string): Promise<string[] | null> {
  try {
    return (await readdir(dir)).filter((name) => name.endsWith('.md')).sort()
  } catch (error) {
    if (missing(error)) return null
    throw error
  }
}

/** A repo's main checkout has a `.git` folder; its other worktrees have a `.git` file. */
export const isMainCheckout = (path: string): Promise<boolean> =>
  stat(`${path}/.git`).then(
    (s) => s.isDirectory(),
    () => false
  )
