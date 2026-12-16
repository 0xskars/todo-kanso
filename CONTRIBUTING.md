# Contributing

Thanks for helping. The best way in is an [issue](https://github.com/0xskars/todo-kanso/issues/new/choose): a bug with steps to reproduce, or an idea with the problem it solves.

Everyone taking part, in issues, pull requests and discussions, follows the [Code of Conduct](CODE_OF_CONDUCT.md).

## Prerequisites

- [Orca](https://orca.dev) 1.4.274 or newer, with its `orca` CLI.
- Node.js, for `npx` (type checking only; the plugin itself has no build step and no dependencies).

## Setup

```sh
git clone https://github.com/0xskars/todo-kanso.git && cd todo-kanso
orca plugin types .      # writes the Orca typings into .orca/
orca plugin dev load .   # then re-run with the --approve <fingerprint> it prints
```

Orca reloads the plugin when files change. A dev-loaded Todo Kanso answers `orca plugin dev request local.todo-kanso <request>`.

## Checks

CI runs these on every push and pull request, against the Orca version pinned in `.github/orca.json`:

```sh
orca plugin types .
npx -y -p typescript@7.0.2 tsc -p . --noEmit   # types
orca plugin validate .                          # manifest and packaging
orca plugin test .                              # unit tests (*.test.ts)
orca plugin release-entry .                     # the catalog entry builds
```

A second job, **Windows**, runs the unit tests on Windows against the same Orca version, as file paths, renames and case differ there.

`orca plugin check .` also renders the panel and checks the board editor; it needs the Orca app, so run it locally.

## Code map

| File | What it does |
| --- | --- |
| `orca-plugin.json` | Manifest: panel, board editor, commands, settings, capabilities. |
| `src/worker.ts` | The worker: every request, agent events, file storage, status bar. |
| `src/model.ts` | Pure to-do rules: quick add, statuses, filters, focus, sessions, checklists. |
| `src/refs.ts` | Addresses such as `WEB-12`. |
| `src/projects.ts` | Project records: names, colours, linked repos, rename and delete. |
| `src/notes.ts` | Pure note rules: titles, limits, which files count as markdown. |
| `src/version.ts` | The shipped version, SemVer order and the one update check (GitHub's latest stable release). |
| `src/todofile.ts` | File storage, pure side: the `.md` format and what to write, read or delete. |
| `src/filesync.ts` | File storage, Node side: reads, atomic writes, deletes. |
| `src/node.d.ts` | Types for the few Node built-ins the worker uses. |
| `src/ui/panel.html`, `panel.ts` | The sidebar panel: to-dos on top, notes below. |
| `src/ui/board.html`, `board.ts` | The board tab, also the panel's large view: the board or the list. |
| `src/ui/app.ts` | Controller for the panel and the board: events, menus, navigation. |
| `src/ui/view.ts` | Pure HTML builders for the list, board and details. |
| `src/ui/notes.ts`, `notes-view.ts` | The Notes pane: controller and HTML builders. |
| `src/ui/history.ts`, `panes.ts`, `swipe.ts` | Back/forward history, per pane, and two-finger swipes. |
| `src/ui/guide.ts` | The Guide page's text, and the instructions for agents. |
| `src/ui/markdown.ts` | A small, safe markdown renderer. |
| `src/ui/links.ts` | Labels for link chips, from the URL alone. |
| `src/ui/html.ts` | HTML escaping. |
| `src/ui/app.css` | All styles. |

## Conventions

- The worker is the only writer of storage; the UI asks it through requests.
- Keep logic pure and in testable modules (`model`, `refs`, `projects`, `notes`, `todofile`, `version`, `view`, `guide`, `history`, `swipe`), with a `*.test.ts` beside each.
- The only network request is the update check in `src/version.ts`, run on a click; a new one needs a reason in `SECURITY.md`.
- No native `<select>` or `<datalist>`; use the existing menus.
- Comments are one line.
- Keep the UI minimal: a new control has to earn its place.

## Pull requests

Pull requests are open to collaborators only. Anyone can read them and comment, and anyone can open an issue; a change that an issue agrees on can be invited as a pull request.

For collaborators:

1. Branch from `main` and keep the change to one topic.
2. Add or update tests for logic changes; CI has to pass.
3. Update `README.md`, `docs/guide.md` and `CHANGELOG.md` (under **Unreleased**) when behaviour changes.
4. Open the pull request and fill in the template. `@0xskars` reviews every change; it is squash-merged.

## Forks

Todo Kanso is MIT licensed: you may fork it, change it and publish your own version. A fork cannot change this repository. If you publish a fork as an Orca plugin, give it its own name and `id` so it is not mistaken for Todo Kanso.

## Releases

A release is a `vX.Y.Z` tag on `main` whose version matches `orca-plugin.json` and has a section in `CHANGELOG.md`. The Release workflow checks both, runs every check, and publishes the GitHub release with its notes and a provenance attestation; the Orca plugin directory picks up the tag within an hour. Only the maintainer can push release tags.

A weekly workflow checks the latest Orca release and opens a pull request that moves CI to it when every check passes, or an issue when one fails.
