// The few Node built-ins the worker uses; it runs in Node, but the plugin has no @types/node.
declare module 'node:fs/promises' {
  export const constants: { R_OK: number; W_OK: number; X_OK: number }
  export function access(path: string, mode: number): Promise<void>
  export function readFile(path: string | URL, encoding: 'utf8'): Promise<string>
  export function writeFile(path: string, data: string): Promise<void>
  export function mkdir(path: string, options: { recursive: true }): Promise<string | undefined>
  export function mkdtemp(prefix: string): Promise<string>
  export function readdir(path: string): Promise<string[]>
  export type Dirent = { name: string; isDirectory(): boolean; isFile(): boolean; isSymbolicLink(): boolean }
  export function readdir(path: string, options: { withFileTypes: true }): Promise<Dirent[]>
  export function symlink(target: string, path: string): Promise<void>
  export function rename(from: string, to: string): Promise<void>
  export function rm(path: string, options?: { force?: boolean; recursive?: boolean }): Promise<void>
  export function stat(path: string): Promise<{ isDirectory(): boolean; isFile(): boolean; size: number; mtimeMs: number }>
}

declare module 'node:os' {
  export function platform(): string
  export function tmpdir(): string
}

declare module 'node:path' {
  export function normalize(path: string): string
}
