# Todo Kanso guide

The same in short, with instructions for your agent: the **?** in the panel's header, or **Guide** in Settings.

## Quick add

```
Fix login #auth !high +web acme/web#42
```

`#label` · `!high` `!med` `!low` · `+project` · `^WEB-12` (a sub-issue of WEB-12; it starts with its project and labels) · links (URLs or `owner/repo#123`)

## CLI

Agents and scripts call Todo Kanso's requests with `orca plugin dev request`, which works when Todo Kanso is loaded as a development plugin (key `local.todo-kanso`).

```sh
K=local.todo-kanso
orca plugin dev request $K todos.list --data '{"filter":"active"}' --json
orca plugin dev request $K todos.add --data '{"text":"Fix login #auth !high +web"}' --json
orca plugin dev request $K todos.get --data '{"ref":"WEB-12"}' --json
orca plugin dev request $K todos.update --data '{"id":"<id>","status":"review"}' --json
orca plugin dev request $K todos.add --data '{"text":"Write the tests","parent":"WEB-12"}' --json
orca plugin dev request $K notes.add --data '{"body":"# Findings\n- [ ] Check the cache"}' --json
```

An agent running in an Orca terminal can claim a to-do:

```sh
orca plugin dev request $K todos.claim --data "{\"id\":\"<id>\",\"workspace\":\"$ORCA_WORKSPACE_ID\",\"terminal\":\"$ORCA_TERMINAL_HANDLE\"}" --json
```

| Area | Requests |
| --- | --- |
| To-dos | `todos.list` (`filter?`, `priority?`, `query?`, `project?`, `repo?`), `todos.get` (`ref` or `id`), `todos.add` (`text`, `project?`, `status?`, `parent?`), `todos.update` (`id` plus any of `title`, `status`, `priority`, `tags`, `description`, `notes`, `project`, `links`, `parent`), `todos.move` (`id`, `status?`, `beforeId?`), `todos.remove` (`id`), `todos.clearDone` (`ids?`), `todos.projects`, `todos.refresh` |
| Agents | `todos.start` (`id`, `workspaceId`, `agent`), `todos.claim` (`id`, `workspace`, `terminal`, `agent?`), `todos.send` (`id`, `terminalId`), `todos.linkSession` (`id`, `sessionId`), `todos.unlinkSession` (`id`, `key`), `sessions.open` (`id`, `key`), `sessions.recent` (`workspaceId?`), `agents.running`, `workspaces.list` |
| Notes | `notes.list`, `notes.add` (`body`, `title?`, `source?`), `notes.update` (`id`, `title?`, `body?`), `notes.remove` (`id`) |
| Labels | `tags.colors`, `tags.setColor` (`tag`, `color`) |
| Projects | `projects.list`, `projects.add` (`name`, `color?`, `repo?`), `projects.update` (`name` plus any of `rename`, `color`, `repo`; `repo: null` unlinks), `projects.remove` (`name`) |
| Views | `board.open` (the large view, in the focused workspace) |

`parent` is a to-do's id or address, or `null` to clear it. Sub-issues go one level deep: a sub-issue cannot have its own, and a to-do with sub-issues cannot become one. `todos.get` adds `parent` and `children`; removing a parent keeps its sub-issues as plain to-dos.

Statuses are `backlog`, `ready`, `doing`, `review`, `done`.

## Projects

**Manage projects…** at the bottom of the focus menu (or **Projects** in Settings) lists every project, even one without to-dos. From a project's `⋯` menu:

- **Rename**: its to-dos follow, keep their addresses, and new ones keep its prefix (`WEB-12` stays `WEB-12`). A project filed in the repo named like it stays linked to that repo.
- **Colour** and **Repository**: the repository is an Orca workspace's repo (`project` in `workspaces.list`). It decides where file storage writes, and focusing on that repo shows the project's to-dos.
- **Delete**: its to-dos move to No project and keep their addresses; no to-do is deleted.

`+name` in quick add and the details' Project field create a project when it is new.

## File storage

With **Storage** set to `files`, each to-do with a project is written to `<repo>/.kanso/todos/<ADDRESS>.md`, where the repo is the project's linked repository, else the Orca workspace whose repository has the project's name (its main checkout first). Other to-dos, notes and agent sessions stay in Orca.

```md
---
id: mx6gpan3-yubw1z
ref: WEB-12
parent: WEB-3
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

Files are read back only on the header's Refresh button, **Todo Kanso: Reload to-dos from files** or `todos.refresh`: new files become to-dos (a `title` is enough), changed files update theirs, deleted files remove theirs. When both sides changed, the newer `updated` wins. `parent` (only on sub-issues) is the parent's address; an address Refresh cannot find is reported and the to-do is kept as a plain one.

## Large view

The expand button in the panel's header opens Todo Kanso in a tab of the focused workspace, with the list or the board; the tab keeps its own choice, so the panel's stays as it was. Close the tab to go back.

Orca opens tabs only for files in a workspace, so the tab is an empty file, `.kanso/To-dos`, created there once and reused. A `.kanso/.gitignore` beside it keeps both out of git; an existing one is left alone.

## Settings

Change them in Orca's Settings or on Todo Kanso's own Settings page, behind the gear in its header.

| Setting | Default | |
| --- | --- | --- |
| **Notes pane** (`notes.enabled`) | on | Show the Notes pane under the to-dos. |
| **Storage** (`storage.mode`) | `orca` | `files` also writes to-dos to `<repo>/.kanso/todos`. |
