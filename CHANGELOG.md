# Changelog

All notable changes are listed here. The format follows [Keep a Changelog](https://keepachangelog.com/en/1.1.0/), and versions follow [Semantic Versioning](https://semver.org/).

## [Unreleased]

### Fixed

- **Start** now offers Pi, Gemini, GitHub Copilot and the other agents Orca 1.4.329 can launch. Your saved choice comes first, even if unfamiliar, followed by agents from running and past sessions already loaded for this to-do ([#17](https://github.com/0xskars/todo-kanso/issues/17)).
- Arrow keys and Enter now pick the displayed priority, Start workspace or conversion agent instead of a project name. Folder choices also work from the keyboard after a failed scan.
- The weekly Orca check can find the plugin typings and test kit again. CI now checks against Orca 1.4.329 ([#16](https://github.com/0xskars/todo-kanso/issues/16)).

## [0.5.3] - 2026-12-27

### Fixed

- **Connect a folder** accepts an existing to-do folder by absolute path, including a WSL share on Windows, even when Orca lists no workspaces ([#13](https://github.com/0xskars/todo-kanso/issues/13)).

## [0.5.2] - 2026-12-16

### Added

- Settings now shows your installed version. **Check for updates** asks GitHub for the latest stable release only when you click. If a newer version is available, you can read the release notes or open Todo Kanso in Orca’s plugin directory to update.

## [0.5.1] - 2026-12-16

### Changed

- Connected folders are checked every 5 seconds instead of 2 after a minute with no changed file and no use of Todo Kanso; a change, a request or an agent event goes back to every 2 seconds at once.

### Fixed

- A new to-do file, or one made by **Move to its own file**, no longer takes the name of a file that differs only in case (`web-3.md` for `WEB-3.md`): on Windows and macOS that wrote over the other file. It gets `WEB-3-2.md` instead.
- The Agent row in a to-do's details fits a narrow panel: Start, Link a past session, Send to session and Copy for agent stack under the pickers, a session's state drops under its agent, and the workspace and session lines show their full text on hover.

## [0.5.0] - 2026-12-11

### Added

- **List files**: a `.md` file whose front matter has `kanso: list` holds many to-dos, one checkbox line each. Sections set the status, `[x]` is done, quick-add tokens set priority, labels, links and parent, `key:value` keeps other fields, indented lines are the description and indented checkboxes are sub-issues. Editing a to-do rewrites only its own lines; new to-dos go to the end of their section, or to the folder's list file when it has one.
- **Move to its own file** under **File** in a list item's details writes it to `<ADDRESS>.md` with the same fields. Request: `todos.moveToFile`.
- **Use as list** on a file reported as holding several tasks adds the `kanso: list` marker and reads it as a list file. Request: `projects.makeList`.
- **Repo-declared folders**: a committed `.kanso/config.json` (`{ "todos": "agent/todos" }`) names a repo's to-do folder; open repos that have it and no connected project are offered in a bar at the top of the list, with **Connect** and dismiss. Requests: `folders.offers`, `folders.connectOffers`, `folders.dismissOffer`.
- **Address prefixes**: a project's prefix is 2–6 uppercase letters or digits, starting with a letter. **Settings › Projects** shows each project's prefix, and **Prefix…** in its menu changes it, with the next address as a preview; a new prefix applies to new to-dos only, and existing ones keep their addresses. Request: `projects.setPrefix`.
- `.kanso/config.json` takes `prefix` and `project`: the prefix applies when connecting and on every read, and `project` names the project an offer creates.
- Settings › **Default folder**: repos with this folder and no config file are offered too. Requests: `folders.default`, `folders.setDefault`.
- Guide: a **List files** section; the instructions for agents explain adding and updating a line in a list file, and list the common mistakes.
- **Auto-reload**: Todo Kanso reads a connected folder's changed, new and deleted files within a few seconds, once a file stops changing. Refresh still reads at once.
- **Problems bar** at the top of the list: list-file lines Todo Kanso cannot read, and warnings for lines read maybe not as meant, with the file, line and **Open**. A to-do whose line cannot be read stays as it was. Request: `files.open`.
- **Conflicts**: when a file changed outside while you edited its to-do, the details say so, with **Use mine** and **Keep file**. Request: `todos.resolveConflict`.
- **Delete all** for the No project scope clears every to-do without a project in one step, after a confirm. Request: `todos.removeAll` with `scope`: `none`.
- To-dos and notes are stored in parts, so a list past 256 KB is kept; the index is written last and an interrupted save leaves the previous data.
- **Notes and dates in list files**: a `Notes:` line under an item's description starts its notes; `done:YYYY-MM-DD` is written when an item is done, and `created:` is kept.
- The list can follow the workspace open in Orca: **Follow workspace** in the scope menu.

### Changed

- A file holding several tasks says how to read it as a list: `holds N tasks; add "kanso: list" to its front matter to read it as a list, or split it into files`.
- The conversion brief makes a checklist a list file in place and splits only other files; the setup brief writes small tasks into `todo-list.md` and bigger ones as their own files.

### Fixed

- A file changed outside since Kanso last read it is read before Kanso writes it, so the file's edits stay and only the fields edited in Kanso are applied. A field changed on both sides keeps the file's value, with a conflict to choose. A file renamed or deleted outside is no longer recreated by a write; the next read decides.
- Connecting a folder again matches its files to existing to-dos by `id`, then by address, so no duplicate to-dos are made; a matched to-do moves into the project.
- Deleting a connected project deletes its to-dos from Kanso instead of leaving them in No project; its files stay and come back if it is connected again.
- An address read from a file is kept as written when no project uses its prefix: it is no longer renumbered, numbering continues after it, and an edit no longer rewrites its `ref`.

## [0.4.2] - 2026-12-08

### Changed

- **Connect a folder** asks for the repo first, then the folder, then the project; the project defaults to the one linked to that repo, or a new one named after it. `projects.folders` takes `repo` alone.
- A file's `status` accepts the same words as `state` (open, closed, in-progress, …).

### Fixed

- Choosing a folder before a project no longer leaves the list on "Scanning…"; a scan ends with folders or an error and Retry.
- Folder suggestions count only the files they read, so a large folder shows its file count instead of conversions nobody checked; documents with only a title or date, and prose folders such as plans or brainstorms, are no longer offered.

## [0.4.1] - 2026-12-07

### Added

- **Import todo.txt**: a `todo.txt` (and `done.txt`) in a connected folder or at the repo root shows under its project in Manage projects; **Import** writes one to-do file per task and leaves the original. Request: `projects.importTodoTxt`.
- `.kansoignore` in a connected folder lists files Todo Kanso does not read.
- **Connect a folder** page: pick a project, its repo and a folder. Open it from the folder button in the header, **Connect folder** in Settings › Projects, a project's ⋯ › Folder, or an empty project.
- **Let an agent set it up**: an agent finds existing to-do lists in the repo and writes one file per task. Request: `projects.setup`.
- Details of a to-do in a connected project show its **File** with **Open**. Request: `todos.openFile`.
- Guide: a **To-dos as files** section.
- Settings › **Theme**, for narrow panels where the header hides its theme button.

### Changed

- A file without front matter that holds several tasks is listed for conversion instead of read as one to-do.
- Folder suggestions count only files with front matter, or files in folders named like todos or tasks; a docs folder is no longer offered.
- Connecting a folder never rewrites the files already in it; a file changes only when you edit its to-do in Todo Kanso.
- The conversion and setup briefs find checklist files, skip prose and design notes, keep titles to the task's first sentence, and leave every other file as it is.

### Fixed

- **Send to agent** and **Send to session** no longer fail on long text; it arrives as one paste.

## [0.4.0] - 2026-12-07

### Added

- **Sub-issues**: a to-do can sit under another, one level deep. Type `^WEB-12` in quick add to add one; it starts with its parent's project and labels.
- A parent shows its sub-issue progress (`2/3`) on rows and cards; a sub-issue shows `↳ WEB-12`. Details list a to-do's sub-issues with an inline "Add sub-issue", and a sub-issue's Parent row opens or detaches its parent.
- "Make sub-issue of…" in details, dragging a to-do onto another, or turning a checklist item into a sub-issue.
- Settings › Sub-issues: keep them in their status, or list them under their parent.
- Hand-offs name a sub-issue's parent, and list a parent's sub-issues with their status.
- Requests: `todos.add` and `todos.update` take `parent` (an id or address; `null` clears it); `todos.get` returns `parent` and `children`. Removing a parent keeps its sub-issues.
- File storage writes `parent: WEB-12` on sub-issues and reads it back on Refresh.
- **Connect folder** ([#1](https://github.com/0xskars/todo-kanso/issues/1)): a project's `⋯` › Folder in Manage projects connects it to a folder in its repo, syncing both ways. Todo Kanso suggests folders that hold to-dos, with what each holds; **Other folder…** takes any path. Disconnecting deletes nothing.
- **Convert with agent**: files Todo Kanso cannot read are listed under their project with the reason; **Send to agent** or **Copy brief** hands an agent the job of converting them. Refresh shows what is left.
- Lenient reading: a file without front matter reads its title from the first heading or its name, and common keys such as `state`, `tags` and `url` are understood.
- Requests: `projects.folders`, `projects.connect`, `projects.disconnect`, `projects.convert`; `todos.refresh` takes `project`.

### Changed

- Settings › Storage is replaced by a folder per project. Projects that used `files` are connected to `.kanso/todos` automatically, with no file rewritten.
- Files in a connected folder keep their names; only to-dos created in Todo Kanso are named `<ADDRESS>.md`.
- Front-matter keys Todo Kanso does not know survive its writes, and a file it cannot read is never overwritten.
- The header's Refresh shows only when a project is connected to a folder.

### Fixed

- The panel escapes every value it puts into HTML, statuses, priorities and colours included, closing two code-scanning alerts.

## [0.3.0] - 2026-12-06

### Added

- A **Guide** page behind the **?** in the header, or in Settings: the basics, quick add, keys and gestures, working with agents, good practice, and instructions to copy into AGENTS.md or CLAUDE.md. It opens once by itself on a fresh install.

## [0.2.2] - 2026-12-04

### Changed

- New cover and README images: the sidebar panels front and centre, in light and dark.

## [0.2.1] - 2026-12-03

### Added

- An icon: three stones, settled, on a black tile.
- **Open large**: the expand button in the panel's header opens Todo Kanso in a tab, with the list or the board.
- Request `board.open`.

### Fixed

- Long rows no longer scroll the sidebar sideways: titles end in "…" on one line, the address and priority always show, and links, labels and other details give way on a narrow list.
- Long labels, links, project names and code in the details, notes and board cards wrap or end in "…" instead of widening the panel.

### Changed

- A repo on this computer shows as its folder name, with the full path on hover.
- The focus menu leaves out repos that only finished to-dos link to, unless a project links the repo or it is in focus.
- The focus menu shows more before it scrolls.

## [0.2.0] - 2026-12-03

### Added

- **Manage projects**, from the bottom of the focus menu or Settings: rename a project (its addresses stay), change its colour, link it to a repo, or delete it (its to-dos move to No project and keep their addresses).
- Projects can exist without to-dos; they show in the focus menu and the Project field's suggestions.
- A project's linked repo decides where its `.kanso/todos` files go, and focusing on that repo shows its to-dos.
- A **Settings** page behind the gear in the header: Notes pane, Storage and Projects, in step with Orca's Settings.
- Requests `projects.list`, `projects.add`, `projects.update` and `projects.remove`.

### Changed

- Kanso is now called **Todo Kanso**, so it is easier to find in the Orca plugin directory. Its id, repository, data and addresses stay the same.

## [0.1.0] - 2026-12-03

### Added

- To-dos with five statuses (Backlog, Ready, In progress, In review, Done), drag to move or reorder.
- List and board in the right sidebar, and the board in its own tab; open count in the status bar.
- Projects, labels with colours, priority, markdown descriptions and notes with checklists, search.
- Quick add: `#label`, `!priority`, `+project` and links in one line.
- Links to repos, issues and PRs; focus on one project, repo or workspace; progress bar.
- Per-project addresses such as `WEB-12` on rows, cards and the details (a click copies it), read with `todos.get`.
- Agent sessions: start, claim, link, open or resume, with live state and automatic status.
- Send a to-do to an agent already running in an Orca terminal as one paste, or copy it for an agent.
- Notes pane: temporary markdown notes and `.md` files, with copy, delete and Undo.
- Back and forward with swipes, Cmd+[ / Cmd+] and the mouse's buttons.
- Created, updated and completed dates.
- Optional file storage in `<repo>/.kanso/todos/*.md`, with a Refresh button and **Todo Kanso: Reload to-dos from files**.
- Settings: **Notes pane** and **Storage**.
- Requests for agents and scripts through `orca plugin dev request`.
