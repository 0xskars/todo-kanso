# Kanso guide

## Quick add

```
Fix login #auth !high +web acme/web#42
```

`#label` · `!high` `!med` `!low` · `+project` · links (URLs or `owner/repo#123`)

## CLI

Agents and scripts call Kanso's requests with `orca plugin dev request`, which works when Kanso is loaded as a development plugin (key `local.todo-kanso`).

```sh
K=local.todo-kanso
orca plugin dev request $K todos.list --data '{"filter":"active"}' --json
orca plugin dev request $K todos.add --data '{"text":"Fix login #auth !high +web"}' --json
orca plugin dev request $K todos.get --data '{"ref":"WEB-12"}' --json
orca plugin dev request $K todos.update --data '{"id":"<id>","status":"review"}' --json
orca plugin dev request $K notes.add --data '{"body":"# Findings\n- [ ] Check the cache"}' --json
```

An agent running in an Orca terminal can claim a to-do:

```sh
orca plugin dev request $K todos.claim --data "{\"id\":\"<id>\",\"workspace\":\"$ORCA_WORKSPACE_ID\",\"terminal\":\"$ORCA_TERMINAL_HANDLE\"}" --json
```

| Area | Requests |
| --- | --- |
| To-dos | `todos.list` (`filter?`, `priority?`, `query?`, `project?`, `repo?`), `todos.get` (`ref` or `id`), `todos.add` (`text`, `project?`, `status?`), `todos.update` (`id` plus any of `title`, `status`, `priority`, `tags`, `description`, `notes`, `project`, `links`), `todos.move` (`id`, `status?`, `beforeId?`), `todos.remove` (`id`), `todos.clearDone` (`ids?`), `todos.projects`, `todos.refresh` |
| Agents | `todos.start` (`id`, `workspaceId`, `agent`), `todos.claim` (`id`, `workspace`, `terminal`, `agent?`), `todos.send` (`id`, `terminalId`), `todos.linkSession` (`id`, `sessionId`), `todos.unlinkSession` (`id`, `key`), `sessions.open` (`id`, `key`), `sessions.recent` (`workspaceId?`), `agents.running`, `workspaces.list` |
| Notes | `notes.list`, `notes.add` (`body`, `title?`, `source?`), `notes.update` (`id`, `title?`, `body?`), `notes.remove` (`id`) |
| Labels | `tags.colors`, `tags.setColor` (`tag`, `color`) |

Statuses are `backlog`, `ready`, `doing`, `review`, `done`.

## File storage

With **Storage** set to `files`, each to-do with a project is written to `<repo>/.kanso/todos/<ADDRESS>.md`, where the repo is the Orca workspace whose repository has the project's name (its main checkout first). Other to-dos, notes and agent sessions stay in Orca.

```md
---
id: mx6gpan3-yubw1z
ref: WEB-12
title: "Fix: the login bug"
status: doing
priority: high
labels: [auth]
links:
  - https://github.com/acme/web/issues/7
created: 2026-12-01T10:00:00.000Z
updated: 2026-12-02T09:30:00.000Z
completed:
---

Description in markdown.

## Notes

Notes in markdown.
```

Files are read back only on the header's Refresh button, **Kanso: Reload to-dos from files** or `todos.refresh`: new files become to-dos (a `title` is enough), changed files update theirs, deleted files remove theirs. When both sides changed, the newer `updated` wins.

## Settings

| Setting | Default | |
| --- | --- | --- |
| **Notes pane** (`notes.enabled`) | on | Show the Notes pane under the to-dos. |
| **Storage** (`storage.mode`) | `orca` | `files` also writes to-dos to `<repo>/.kanso/todos`. |
