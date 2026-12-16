# Security

## Reporting a vulnerability

Please report it privately through [GitHub's private vulnerability reporting](https://github.com/0xskars/todo-kanso/security/advisories/new), not in a public issue. Include what you found, how to reproduce it and the Todo Kanso and Orca versions.

Fixes go into the latest version.

## What Todo Kanso can do

Todo Kanso is a `trusted-worker` plugin: its worker runs as a Node.js process on the Orca host with your user account's access. It reads its version from its own `orca-plugin.json`. It reads, writes and deletes `.md` files in connected to-do folders and checks `<repo>/.git` to find a repo's main checkout.

**Check for updates** (`version.check`) makes one anonymous HTTPS request to `https://api.github.com/repos/0xskars/todo-kanso/releases/latest`. It sends no token, cookie or to-do data, follows no redirects and times out after 8 seconds. GitHub sees the host’s IP address. There are no background checks.

**Get update** and **Release notes** open fixed pages (`https://orca.dev/plugins/0xskars/todo-kanso`, `https://github.com/0xskars/todo-kanso/releases/latest`) in your browser through Orca, which may ask you first. Todo Kanso never downloads or installs an update itself.

It asks Orca for:

| Capability | Why |
| --- | --- |
| `storage:own` | Keep to-dos, notes, addresses, label colours and view state in Todo Kanso's own storage. |
| `workspace:read` | List workspaces and the agents running in them, for Start, Send, Focus and file storage. |
| `workspace:write` | Open a linked session's workspace and focus its terminal. |
| `agent:read` | Hear agent status changes, to show live state and move to-dos. |
| `agent:launch` | Start an agent on a to-do and resume a linked session. |
| `history:read` | List past agent sessions so one can be linked (titles and metadata, never the conversation). |
| `settings:own` | Read Todo Kanso's own settings. |
| `terminal:send` | Type a to-do into a running agent's terminal (Send to agent). |

`orca plugin inspect .` prints the same access as Orca describes it.
