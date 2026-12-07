// Folder suggestions for Connect folder: which folders in a repo hold markdown to-dos.

/** A folder Kanso offers: `files` .md read, `todos` that parse, `kanso` with an id and ref, `convert` = files - todos. `path` is repo-relative. */
export type FolderSuggestion = { path: string; files: number; todos: number; kanso: number; convert: number }

/** One scanned folder: repo-relative `path`, its `.md` names, and the texts read from some of them. */
export type DirSample = { path: string; md: string[]; samples: { name: string; text: string }[] }
