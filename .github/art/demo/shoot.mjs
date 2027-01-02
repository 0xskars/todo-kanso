// Drives headless Chrome over the DevTools protocol: captures the demo panel and board, then lays out the README and catalog images.
// node shoot.mjs captures <bundle dir> <captures dir> [scene…]   — each scene (or those named) in both themes, from the esbuild bundles of panel.ts and board.ts
// node shoot.mjs images <captures dir> <images dir>     — board-*.png and settings-*.png
// node shoot.mjs render <page.html[#hash]> <width> <height> <scale> <png>   — one art page, such as hero.html#dark or cover.html
import { spawn } from 'node:child_process'
import { copyFileSync, mkdirSync, mkdtempSync, readFileSync, realpathSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { basename, dirname, join, relative, resolve } from 'node:path'
import { fileURLToPath, pathToFileURL } from 'node:url'

const CHROME = '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome'
const here = dirname(fileURLToPath(import.meta.url))
const root = resolve(here, '../../..')
const THEMES = ['dark', 'light']
const PANEL = [420, 800]
/** The hero's and the cover's panels, taller than the composites' cards. */
const TALL = [420, 872]


/** Each state as the page opens it (`ui`, `notesUi`: stored view state) and the clicks that follow. */
const SCENES = {
  'r3-header': { page: 'panel', size: [420, 360], notesUi: { collapsed: true } },
  'r3-header-300': { page: 'panel', size: [300, 360], notesUi: { collapsed: true } },
  'r3-connect': { page: 'panel', ui: { scope: 'project:Web' }, notesUi: { collapsed: true }, steps: openConnect },
  'r3-connect-300': { page: 'panel', ui: { scope: 'project:Web' }, size: [300, 800], notesUi: { collapsed: true }, steps: openConnect },
  'r3-connect-repo': { page: 'panel', ui: { scope: 'project:Web' }, notesUi: { collapsed: true }, steps: (tab) => connectMenu(tab, 'connect-repo') },
  'r3-connect-folder': { page: 'panel', ui: { scope: 'project:Web' }, notesUi: { collapsed: true }, steps: (tab) => connectMenu(tab, 'connect-folder') },
  'r3-connect-agent': { page: 'panel', ui: { scope: 'project:Web' }, notesUi: { collapsed: true }, steps: (tab) => connectMenu(tab, 'connect-agent') },
  'r3-connect-done': {
    page: 'panel',
    ui: { scope: 'project:Web' },
    notesUi: { collapsed: true },
    steps: async (tab) => {
      await openConnect(tab)
      await tab.click('[data-action="connect-go"]:not([disabled])', '[data-action="connect-done"]')
    }
  },
  'r3-projects': { page: 'panel', notesUi: { collapsed: true }, steps: openProjects },
  'r3-empty': { page: 'panel', notesUi: { collapsed: true }, ui: { scope: 'project:Mobile' }, ready: '.empty-connect' },
  'r3-file': { page: 'panel', notesUi: { collapsed: true }, steps: openFileRow },
  'r3-file-300': { page: 'panel', size: [300, 800], notesUi: { collapsed: true }, steps: openFileRow },
  'r3-guide-files': { page: 'panel', notesUi: { collapsed: true }, steps: async (tab) => (await openGuide(tab), tab.top('#g-files')) },
  'cn-projects': { page: 'panel', notesUi: { collapsed: true }, steps: openProjects },
  'cn-projects-300': { page: 'panel', size: [300, 800], notesUi: { collapsed: true }, steps: openProjects },
  'cn-folder-scanning': { page: 'panel', notesUi: { collapsed: true }, steps: (tab) => openFolder(tab, false) },
  'cn-folder-menu': { page: 'panel', notesUi: { collapsed: true }, steps: (tab) => openFolder(tab, true) },
  'cn-other-folder': {
    page: 'panel',
    notesUi: { collapsed: true },
    steps: async (tab) => {
      await openFolder(tab, true)
      await tab.click('.proj-more [data-action="menu-pick"][data-value="folder-other"]', '#p-folder')
    }
  },
  'cn-confirm': {
    page: 'panel',
    notesUi: { collapsed: true },
    steps: async (tab) => {
      await openFolder(tab, true)
      await tab.click('.proj-more [data-action="menu-pick"][data-value="folder:docs/tasks"]', '.proj-row.is-confirm')
    }
  },
  'cn-convert': { page: 'panel', notesUi: { collapsed: true }, steps: openConvert },
  'cn-convert-send': {
    page: 'panel',
    notesUi: { collapsed: true },
    steps: async (tab) => {
      await openConvert(tab)
      await tab.click('[data-action="menu"][data-value="convert-send"]', '.send-pick .menu-list .menu-item')
      await tab.fit('.send-pick .menu-list')
    }
  },
  'cn-settings': { page: 'panel', notesUi: { collapsed: true }, steps: (tab) => tab.click('[data-action="settings"]', '.settings') },
  'cn-header': { page: 'panel', size: [420, 360], notesUi: { collapsed: true } },
  'cn-header-300': { page: 'panel', size: [300, 360], notesUi: { collapsed: true } },
  'l-offers': { page: 'panel', offers: true, notesUi: { collapsed: true }, ready: '.offers' },
  'l-offers-300': { page: 'panel', offers: true, size: [300, 800], notesUi: { collapsed: true }, ready: '.offers' },
  'lv-problems': { page: 'panel', live: true, notesUi: { collapsed: true }, ready: '.problems', steps: (tab) => tab.click('[data-action="problems-show"]', '.problem-list') },
  'lv-problems-300': { page: 'panel', live: true, size: [300, 800], notesUi: { collapsed: true }, ready: '.problems', steps: (tab) => tab.click('[data-action="problems-show"]', '.problem-list') },
  'lv-conflict': { page: 'panel', live: true, notesUi: { collapsed: true }, steps: async (tab) => (await openTodo(tab, 'web-3'), await tab.waitFor(() => document.querySelector('.d-conflict'))) },
  'fw-menu': { page: 'panel', notesUi: { collapsed: true }, steps: (tab) => tab.click('[data-action="menu"][data-value="scope"]', '.scope .menu-list [data-value="follow"]') },
  'fw-following': { page: 'panel', ui: { follow: true }, notesUi: { collapsed: true }, ready: '.scope.is-following', steps: followingWeb },
  'fw-following-300': { page: 'panel', ui: { follow: true }, size: [300, 800], notesUi: { collapsed: true }, ready: '.scope.is-following', steps: followingWeb },
  'px-projects': { page: 'panel', notesUi: { collapsed: true }, steps: openProjects },
  'px-projects-300': { page: 'panel', size: [300, 800], notesUi: { collapsed: true }, steps: openProjects },
  'rm-confirm': { page: 'panel', notesUi: { collapsed: true }, steps: openDeleteConfirm },
  'l-settings': {
    page: 'panel',
    notesUi: { collapsed: true },
    steps: async (tab) => {
      await tab.click('[data-action="settings"]', '#s-folder')
      await tab.waitFor(() => document.querySelector('#s-folder').value === 'agent/todos')
      await tab.fit('#s-folder')
    }
  },
  'l-file': { page: 'panel', notesUi: { collapsed: true }, steps: openListItem },
  'l-file-300': { page: 'panel', size: [300, 800], notesUi: { collapsed: true }, steps: openListItem },
  'l-convert': {
    page: 'panel',
    notesUi: { collapsed: true },
    steps: async (tab) => {
      await openConvert(tab)
      await tab.fit('.convert-list')
    }
  },
  // Opening the menu scans again; the scene waits for its folders, so cn-folder-scanning keeps the scan's 1.5 s delay.
  'l-connect-folder': {
    page: 'panel',
    ui: { scope: 'project:Web' },
    notesUi: { collapsed: true },
    steps: async (tab) => {
      await connectMenu(tab, 'connect-folder')
      await tab.waitFor(() => !document.querySelector('[data-menu="connect-folder"] .menu-list').textContent.includes('Scanning'))
      await tab.fit('[data-menu="connect-folder"] .menu-list')
    }
  },
  // Check for updates on synthetic answers (host.ts); uv-checking's never comes.
  'uv-idle': { page: 'panel', notesUi: { collapsed: true }, steps: openVersion },
  'uv-checking': { page: 'panel', notesUi: { collapsed: true }, steps: (tab) => checkUpdates(tab, false) },
  'uv-current': { page: 'panel', update: 'current', notesUi: { collapsed: true }, steps: checkUpdates },
  'uv-newer': { page: 'panel', update: 'newer', notesUi: { collapsed: true }, steps: checkUpdates },
  'uv-ahead': { page: 'panel', update: 'ahead', notesUi: { collapsed: true }, steps: checkUpdates },
  'uv-offline': { page: 'panel', update: 'offline', notesUi: { collapsed: true }, steps: checkUpdates },
  'uv-rate-limited': { page: 'panel', update: 'rate-limited', notesUi: { collapsed: true }, steps: checkUpdates },
  'uv-newer-300': { page: 'panel', update: 'newer', size: [300, 800], notesUi: { collapsed: true }, steps: checkUpdates },
  'uv-newer-320': { page: 'panel', update: 'newer', size: [320, 800], notesUi: { collapsed: true }, steps: checkUpdates },
  'uv-checking-300': { page: 'panel', size: [300, 800], notesUi: { collapsed: true }, steps: (tab) => checkUpdates(tab, false) },
  'uv-offline-300': { page: 'panel', update: 'offline', size: [300, 800], notesUi: { collapsed: true }, steps: checkUpdates },
  'uv-rate-limited-320': { page: 'panel', update: 'rate-limited', size: [320, 800], notesUi: { collapsed: true }, steps: checkUpdates },
  'uv-ahead-300': { page: 'panel', update: 'ahead', size: [300, 800], notesUi: { collapsed: true }, steps: checkUpdates },
  'uv-keyboard': { page: 'panel', update: 'newer', notesUi: { collapsed: true }, steps: keyboardUpdate },
  'uv-keyboard-300': { page: 'panel', update: 'newer', size: [300, 800], notesUi: { collapsed: true }, steps: keyboardUpdate },
  'uv-board-newer': { page: 'board', update: 'newer', size: [1280, 800], steps: checkUpdates },
  'uv-board-offline': { page: 'board', update: 'offline', size: [1280, 800], steps: checkUpdates },
  board: { page: 'board', size: [1280, 800] },
  list: { page: 'panel', size: TALL, notesUi: { split: 0.35 } },
  details: {
    page: 'panel',
    size: TALL,
    notesUi: { collapsed: true },
    steps: async (tab) => {
      await tab.click('#list [data-action="open"][data-id="web-2"] .title-text', '#d-agent')
      await tab.waitFor(() => !document.querySelector('#d-agent')?.textContent.includes('Loading'))
      await tab.click('[data-action="menu"][data-value="send-session"]')
      await tab.waitFor(() => document.querySelectorAll('.send-pick .menu-list .menu-item').length === 2)
      await tab.fit('.send-pick .menu-list')
    }
  },
  settings: { page: 'panel', notesUi: { collapsed: true }, steps: (tab) => tab.click('[data-action="settings"]', '.settings') },
  projects: {
    page: 'panel',
    notesUi: { collapsed: true },
    steps: async (tab) => {
      await tab.click('[data-action="settings"]', '.settings')
      await tab.click('[data-action="open-projects"]', '#p-rows .proj-row')
      await tab.click('[data-action="menu"][data-value="proj:Web"]', '.proj-more .menu-list')
    }
  },
  focus: { page: 'panel', notesUi: { collapsed: true }, steps: (tab) => tab.click('[data-action="menu"][data-value="scope"]', '.scope .menu-list') },
  manage: {
    page: 'panel',
    size: TALL,
    notesUi: { split: 0.42, selected: 'release' },
    ready: '.note-nav',
    steps: async (tab) => {
      await tab.click('[data-action="settings"]', '.settings')
      await tab.click('[data-action="open-projects"]', '#p-rows .proj-row')
      await tab.click('[data-action="menu"][data-value="proj:Web"]', '.proj-more .menu-list')
    }
  },
  'header-300': { page: 'panel', size: [300, 360], notesUi: { collapsed: true } },
  'header-420': { page: 'panel', size: [420, 360], notesUi: { collapsed: true } },
  /** The fullest header: file storage adds Refresh. */
  'header-300-files': {
    page: 'panel',
    size: [300, 360],
    notesUi: { collapsed: true },
    steps: async (tab) => {
      await tab.click('[data-action="settings"]', '.settings')
      await tab.click('[data-action="set-storage"][data-value="files"]', '.segmented[data-value="files"]')
      await tab.click('[data-action="close"]', '[data-action="refresh"]')
    }
  },
  guide: { page: 'panel', notesUi: { collapsed: true }, steps: openGuide },
  'guide-agents': { page: 'panel', notesUi: { collapsed: true }, steps: async (tab) => (await openGuide(tab), tab.top('#g-keys')) },
  'guide-brief': { page: 'panel', notesUi: { collapsed: true }, steps: async (tab) => (await openGuide(tab), tab.top('#g-agent-brief')) },
  'guide-brief-300': { page: 'panel', size: [300, 800], notesUi: { collapsed: true }, steps: async (tab) => (await openGuide(tab), tab.top('#g-agent-brief')) },
  'guide-copied': {
    page: 'panel',
    notesUi: { collapsed: true },
    steps: async (tab) => {
      await openGuide(tab)
      await tab.top('#g-agent-brief')
      await tab.click('[data-action="copy-brief"]', '.guide-copy.is-copied')
    }
  },
  'guide-board': { page: 'board', size: [1280, 800], steps: openGuide },
  'ag-keyboard': { page: 'panel', notesUi: { collapsed: true }, steps: keyboardMenus },
  'cn-convert-keyboard': {
    page: 'panel',
    notesUi: { collapsed: true },
    steps: async (tab) => {
      await openConvert(tab)
      await tab.fit('[data-value="convert-send"]')
      await tab.click('[data-value="convert-send"]', '.send-pick [data-value="term-codex"]')
      await tab.key('End')
      await tab.key('Enter')
      await tab.waitFor(() => document.querySelector('.send-note')?.textContent === 'Sent to Codex')
    }
  },
  'ag-details': { page: 'panel', notesUi: { collapsed: true }, steps: (tab) => openAgent(tab, 'web-3') },
  'ag-details-300': { page: 'panel', size: [300, 800], notesUi: { collapsed: true }, steps: (tab) => openAgent(tab, 'web-3') },
  'ag-details-300-linked': { page: 'panel', size: [300, 800], notesUi: { collapsed: true }, steps: (tab) => openAgent(tab, 'web-7') },
  'sub-list': { page: 'panel', notesUi: { collapsed: true } },
  'sub-list-300': { page: 'panel', size: [300, 800], notesUi: { collapsed: true } },
  'sub-board': { page: 'board', size: [1280, 800], scale: 1 },
  'sub-parent-details': { page: 'panel', notesUi: { collapsed: true }, steps: async (tab) => (await openTodo(tab, 'web-2'), tab.top('#d-subs-wrap')) },
  'sub-parent-add': {
    page: 'panel',
    notesUi: { collapsed: true },
    steps: async (tab) => {
      await openTodo(tab, 'web-2')
      await tab.top('#d-subs-wrap')
      await tab.click('#d-sub-add')
      await tab.type('Keyboard focus rings')
    }
  },
  'sub-child-details': { page: 'panel', notesUi: { collapsed: true }, steps: (tab) => openTodo(tab, 'web-7') },
  'sub-make-sub': {
    page: 'panel',
    notesUi: { collapsed: true },
    steps: async (tab) => {
      await openTodo(tab, 'web-3')
      await tab.click('#d-parent-find', '#d-parent-menu .menu-item')
      await tab.fit('#d-parent-menu .menu-list')
    }
  },
  'sub-checklist-promote': {
    page: 'panel',
    notesUi: { collapsed: true },
    steps: async (tab) => {
      await openTodo(tab, 'web-2')
      await tab.fit('.md-task:last-of-type')
      await tab.hover('.md-task:last-of-type .promote')
    }
  },
  'sub-nested-settings': {
    page: 'panel',
    notesUi: { collapsed: true },
    steps: async (tab) => {
      await tab.click('[data-action="settings"]', '.settings')
      await tab.click('[data-action="set-subs"][data-value="parent"]', '[data-action="set-subs"][data-value="parent"][aria-checked="true"]')
    }
  },
  'sub-nested': {
    page: 'panel',
    notesUi: { collapsed: true },
    steps: async (tab) => {
      await tab.click('[data-action="settings"]', '.settings')
      await tab.click('[data-action="set-subs"][data-value="parent"]', '[data-action="set-subs"][data-value="parent"][aria-checked="true"]')
      await tab.click('[data-action="close"]', '#list [data-action="open"]')
    }
  }
}

/** The header's folder button; waits for the folder scan of the prefilled repo. */
async function openConnect(tab) {
  // The header button hides at narrow widths; Settings › Projects › Connect folder is the other way in.
  if (await tab.call(() => document.querySelector('.folder-btn')?.offsetParent)) await tab.click('.folder-btn', '.connect-steps')
  else (await openProjects(tab), await tab.click('.page-action[data-action="connect"]', '.connect-steps'))
  await tab.waitFor(() => !document.querySelector('.connect-steps')?.textContent.includes('Scanning'))
}

async function connectMenu(tab, name) {
  await openConnect(tab)
  await tab.click(`[data-action="menu"][data-value="${name}"]`, `[data-menu="${name}"] .menu-list`)
  await tab.fit(`[data-menu="${name}"] .menu-list`)
}

/** Ship dark mode (Web, connected) with its File row shown. */
async function openFileRow(tab) {
  await openTodo(tab, 'web-2')
  await tab.waitFor(() => !document.querySelector('#d-file-row')?.hidden)
  await tab.fit('#d-file-row')
}

async function openProjects(tab) {
  await tab.click('[data-action="settings"]', '.settings')
  await tab.click('[data-action="open-projects"]', '#p-rows .proj-row')
}

/** Web's ⋯ → Folder; `loaded` waits for the scan's suggestions. */
async function openFolder(tab, loaded) {
  await openProjects(tab)
  await tab.click('[data-action="menu"][data-value="proj:Web"]', '.proj-more .menu-list')
  await tab.click('.proj-more [data-action="menu-pick"][data-value="folder"]', '.proj-more .menu-list')
  if (loaded) await tab.waitFor(() => document.querySelector('.proj-more [data-value="folder-other"]') && document.querySelectorAll('.proj-more .menu-item').length > 3)
  await tab.fit('.proj-more .menu-list')
}

/** Web's ⋯ → Delete, the confirm a connected project shows. */
async function openDeleteConfirm(tab) {
  await openProjects(tab)
  await tab.click('[data-action="menu"][data-value="proj:Web"]', '.proj-more .menu-list')
  await tab.click('.proj-more [data-action="menu-pick"][data-value="delete"]', '.proj-row.is-confirm')
}

/** WEB-3, an item of Web's list file, with its File row shown. */
async function openListItem(tab) {
  await openTodo(tab, 'web-3')
  await tab.waitFor(() => document.querySelector('#d-file-row .file-move'))
  await tab.fit('#d-file-row')
}

async function openConvert(tab) {
  await openProjects(tab)
  await tab.click('[data-action="project-problems"][data-tag="Web"]', '.convert-files')
}

/** A to-do's details, opened from the list. */
async function openTodo(tab, id) {
  await tab.click(`#list [data-action="open"][data-id="${id}"] .title-text`, '#d-agent')
}

/** A to-do's Agent section once its lists have loaded; the pointer rests on its label. */
async function openAgent(tab, id) {
  await openTodo(tab, id)
  await tab.waitFor(() => !document.querySelector('#d-agent')?.textContent.includes('Loading'))
  await tab.top('#d-agent')
  await tab.hover('.prop:has(#d-agent) .prop-name')
}

/** Enter picks the next visible priority, workspace and agent, not a project suggestion. */
async function keyboardMenus(tab) {
  const pickNext = async (name) => {
    await tab.click(`[data-action="menu"][data-value="${name}"]`, `[data-menu="${name}"] .menu-list`)
    await tab.key('ArrowDown')
    await tab.key('Enter')
  }
  await pickNext('priority')
  await tab.waitFor(() => document.querySelector('#filter-note strong')?.textContent === 'High')
  await openAgent(tab, 'web-2')
  await pickNext('workspace')
  await tab.waitFor(() => document.querySelector('.workspace-pick .menu-button-label')?.textContent === 'api')
  await tab.click('[data-value="send-session"]', '.send-pick [data-value="term-codex"]')
  await tab.key('Escape')
  await pickNext('agent')
  await tab.waitFor(() => document.querySelector('.agent-pick .menu-button-label')?.textContent === 'Codex')
}

/** Following the demo's focused workspace, ws-web: its repo acme/web is Web's. */
async function followingWeb(tab) {
  await tab.waitFor(() => document.querySelector('.scope-name')?.textContent === 'Web')
}

/** Settings, scrolled to its Version row. */
async function openVersion(tab) {
  await tab.click('[data-action="settings"]', '.setting-version')
  await tab.waitFor(() => document.querySelector('#s-version-status')?.textContent.startsWith('v'))
  await tab.fit('.setting-version')
}

/** Check for updates, clicked twice while it runs; one request goes out. `settle` waits for the answer. */
async function checkUpdates(tab, settle = true) {
  await openVersion(tab)
  await tab.click('[data-action="check-update"]', '[data-action="check-update"][aria-busy="true"]')
  await tab.click('[data-action="check-update"]')
  if (settle) await tab.waitFor(() => !document.querySelector('[data-action="check-update"][aria-busy]'))
  await tab.fit('.setting-version')
  const checks = await tab.call(() => globalThis.demo.checks)
  if (checks !== 1) throw new Error(`${checks} update checks for two clicks`)
}

/** Keyboard only: Tab to Check for updates, Enter, then Tab to Get update and Enter; focus stays put while it checks. */
async function keyboardUpdate(tab) {
  await openVersion(tab)
  await tab.call(() => document.querySelector('.setting-link[data-action="guide"]').focus())
  await tab.key('Tab')
  await tab.waitFor(() => document.activeElement?.dataset.action === 'check-update')
  await tab.key('Enter')
  await tab.waitFor(() => document.querySelector('[data-action="check-update"][aria-busy]') && document.activeElement?.dataset.action === 'check-update')
  await tab.waitFor(() => document.querySelector('[data-action="get-update"]'))
  if ((await tab.call(() => document.activeElement?.dataset.action)) !== 'check-update') throw new Error('focus left Check for updates')
  await tab.key('Tab')
  await tab.waitFor(() => document.activeElement?.dataset.action === 'get-update')
  await tab.key('Enter')
  await tab.waitFor(() => globalThis.demo.opened.length === 1)
  await tab.key('Tab')
  await tab.waitFor(() => document.activeElement?.dataset.action === 'release-notes')
  await tab.key('Enter')
  await tab.waitFor(() => globalThis.demo.opened.length === 2)
  const opened = await tab.call(() => globalThis.demo.opened)
  if (opened[0] !== 'https://orca.dev/plugins/0xskars/todo-kanso') throw new Error(`Get update opened ${opened[0]}`)
  if (opened[1] !== 'https://github.com/0xskars/todo-kanso/releases/latest') throw new Error(`Release notes opened ${opened[1]}`)
  await tab.fit('.setting-version')
}

/** The Guide from the header's ? button. */
async function openGuide(tab) {
  await tab.click('[data-action="guide"]', '.guide')
}

const COMPOSITES = {
  settings: [
    ['settings', 'Settings'],
    ['projects', 'Projects'],
    ['focus', 'Focus']
  ]
}

/** Repo files relative to the repo, others in full. */
const shown = (file) => (relative(root, file).startsWith('..') ? file : relative(root, file))

const sleep = (ms) => new Promise((r) => setTimeout(r, ms))

/** Headless Chrome with one tab, spoken to over its DevTools WebSocket. */
async function openChrome() {
  const profile = mkdtempSync(join(tmpdir(), 'kanso-chrome-'))
  const chrome = spawn(CHROME, ['--headless=new', '--remote-debugging-port=0', `--user-data-dir=${profile}`, '--no-first-run', '--hide-scrollbars', '--disable-gpu', 'about:blank'], { stdio: ['ignore', 'ignore', 'pipe'] })
  const browserUrl = await new Promise((ok, fail) => {
    let log = ''
    chrome.stderr.on('data', (chunk) => {
      log += chunk
      const found = /DevTools listening on (ws:\/\/\S+)/.exec(log)
      if (found) ok(found[1])
    })
    chrome.on('exit', () => fail(new Error(`Chrome exited:\n${log}`)))
  })
  const { host } = new URL(browserUrl)
  const targets = await (await fetch(`http://${host}/json/list`)).json()
  const ws = new WebSocket(targets.find((t) => t.type === 'page').webSocketDebuggerUrl)
  await new Promise((ok, fail) => {
    ws.addEventListener('open', ok)
    ws.addEventListener('error', fail)
  })

  let next = 0
  const pending = new Map()
  let pageError = null
  ws.addEventListener('message', ({ data }) => {
    const m = JSON.parse(data)
    if (m.id) {
      const p = pending.get(m.id)
      pending.delete(m.id)
      if (m.error) p.fail(new Error(`${p.method}: ${m.error.message}`))
      else p.ok(m.result)
    } else if (m.method === 'Runtime.exceptionThrown') pageError ??= m.params.exceptionDetails.exception?.description ?? m.params.exceptionDetails.text
  })
  const send = (method, params = {}) =>
    new Promise((ok, fail) => {
      pending.set(++next, { ok, fail, method })
      ws.send(JSON.stringify({ id: next, method, params }))
    })
  const evaluate = async (expression) => {
    const { result, exceptionDetails } = await send('Runtime.evaluate', { expression, returnByValue: true, awaitPromise: true })
    if (exceptionDetails) throw new Error(`${expression}: ${exceptionDetails.exception?.description ?? exceptionDetails.text}`)
    return result.value
  }
  // Runs `fn` in the page with `args` passed as JSON values, never spliced into code.
  const call = async (fn, ...args) => {
    const { result: global } = await send('Runtime.evaluate', { expression: 'globalThis' })
    const { result, exceptionDetails } = await send('Runtime.callFunctionOn', { functionDeclaration: String(fn), objectId: global.objectId, arguments: args.map((value) => ({ value })), returnByValue: true, awaitPromise: true })
    if (exceptionDetails) throw new Error(`${fn}: ${exceptionDetails.exception?.description ?? exceptionDetails.text}`)
    return result.value
  }
  const center = (selector) => call((s) => { const r = document.querySelector(s).getBoundingClientRect(); return { x: r.x + r.width / 2, y: r.y + r.height / 2 } }, selector)
  await send('Runtime.enable')
  await send('Emulation.setEmulatedMedia', { features: [{ name: 'prefers-reduced-motion', value: 'reduce' }] })

  const tab = {
    evaluate,
    call,
    async waitFor(fn, ...args) {
      for (const end = Date.now() + 5000; Date.now() < end; await sleep(50)) if (await call(fn, ...args)) return
      throw new Error(`Timed out waiting for ${fn} ${JSON.stringify(args)}`)
    },
    async open(url, [width, height], scale = 2) {
      await send('Emulation.setDeviceMetricsOverride', { width, height, deviceScaleFactor: scale, mobile: false })
      await send('Page.navigate', { url: 'about:blank' })
      await send('Page.navigate', { url })
      await tab.waitFor((u) => location.href === u && document.readyState === 'complete', url)
      pageError = null
    },
    /** A real mouse click in the middle of `selector`; then waits for `ready`, if given. */
    async click(selector, ready) {
      await tab.waitFor((s) => document.querySelector(s), selector)
      const { x, y } = await center(selector)
      for (const type of ['mouseMoved', 'mousePressed', 'mouseReleased']) await send('Input.dispatchMouseEvent', { type, x, y, button: 'left', clickCount: 1 })
      if (ready) await tab.waitFor((s) => document.querySelector(s), ready)
      await sleep(300)
    },
    /** Moves the mouse onto the middle of `selector`. */
    async hover(selector) {
      const { x, y } = await center(selector)
      await send('Input.dispatchMouseEvent', { type: 'mouseMoved', x, y })
      await sleep(300)
    },
    /** Types into the focused field. */
    type: (text) => send('Input.insertText', { text }),
    /** Presses a key (Tab, Enter) in the focused element, as a keyboard does. */
    async key(name) {
      const keys = { Tab: { code: 'Tab', windowsVirtualKeyCode: 9 }, Enter: { code: 'Enter', windowsVirtualKeyCode: 13, text: '\r' } }
      await send('Input.dispatchKeyEvent', { type: 'keyDown', key: name, ...keys[name] })
      await send('Input.dispatchKeyEvent', { type: 'keyUp', key: name, ...keys[name], text: undefined })
      await sleep(100)
    },
    /** Scrolls the nearest scrolling ancestor, else the page, so `selector` starts at its top. */
    top: (selector) =>
      call((s) => {
        const el = document.querySelector(s)
        let box = el.parentElement
        while (box && !(box.scrollHeight > box.clientHeight && /auto|scroll/.test(getComputedStyle(box).overflowY))) box = box.parentElement
        box ??= document.scrollingElement
        box.scrollTop += el.getBoundingClientRect().top - (box === document.scrollingElement ? 0 : box.getBoundingClientRect().top) - 12
      }, selector),
    /** Scrolls the nearest scrolling ancestor just enough to show all of `selector`. */
    fit: (selector) =>
      call((s) => {
        const el = document.querySelector(s)
        let box = el.parentElement
        while (box && !(box.scrollHeight > box.clientHeight && /auto|scroll/.test(getComputedStyle(box).overflowY))) box = box.parentElement
        if (box) box.scrollTop += Math.max(0, el.getBoundingClientRect().bottom + 16 - box.getBoundingClientRect().bottom)
      }, selector),
    async shot(file) {
      await sleep(400)
      if (pageError) throw new Error(`${file}: ${pageError}`)
      const error = await evaluate(`(() => { const e = document.querySelector('#error'); return e && !e.hidden ? e.textContent : null })()`)
      if (error) throw new Error(`${file}: the page shows an error: ${error}`)
      const { data } = await send('Page.captureScreenshot', { format: 'png' })
      writeFileSync(file, Buffer.from(data, 'base64'))
      console.log(`  ${shown(file)}`)
    },
    async close() {
      ws.close()
      const gone = new Promise((ok) => chrome.once('exit', ok))
      chrome.kill()
      await gone
      rmSync(profile, { recursive: true, force: true, maxRetries: 5 })
    }
  }
  return tab
}

/** The plugin's own page, pointing at its stylesheet and the demo bundle. */
function writePage(bundles, page) {
  const ui = pathToFileURL(join(root, 'src/ui')).href
  const html = readFileSync(join(root, `src/ui/${page}.html`), 'utf8')
    .replace('href="./app.css"', `href="${ui}/app.css"`)
    .replace(`<script type="module" src="./${page}.ts"></script>`, `<script src="./${page}.js"></script>`)
  if (!html.includes(`${page}.js`)) throw new Error(`src/ui/${page}.html: its script tag changed; update writePage`)
  writeFileSync(join(bundles, `${page}.html`), html)
  return pathToFileURL(join(bundles, `${page}.html`)).href
}

/** `only`: scene names to capture; all when empty. */
async function captures(bundles, out, only = []) {
  const pages = { panel: writePage(bundles, 'panel'), board: writePage(bundles, 'board') }
  const tab = await openChrome()
  try {
    for (const [name, scene] of Object.entries(SCENES)) {
      if (only.length && !only.includes(name)) continue
      for (const theme of THEMES) {
        const seed = encodeURIComponent(JSON.stringify({ theme, ui: scene.ui, notesUi: scene.notesUi, offers: scene.offers, live: scene.live, update: scene.update }))
        await tab.open(`${pages[scene.page]}#${seed}`, scene.size ?? PANEL, scene.scale)
        if (!scene.ready) await tab.waitFor(() => document.querySelector('[data-action="open"]'))
        else await tab.waitFor((s) => document.querySelector(s), scene.ready)
        await scene.steps?.(tab)
        await tab.shot(join(out, `${name}-${theme}.png`))
      }
    }
  } finally {
    await tab.close()
  }
}

async function images(caps, out) {
  for (const theme of THEMES) {
    copyFileSync(join(caps, `board-${theme}.png`), join(out, `board-${theme}.png`))
    console.log(`  ${shown(join(out, `board-${theme}.png`))}`)
  }
  const tab = await openChrome()
  try {
    for (const [name, cards] of Object.entries(COMPOSITES)) {
      for (const theme of THEMES) {
        await tab.open(pathToFileURL(join(here, 'composite.html')).href, [1280, 800])
        const list = cards.map(([scene, caption]) => ({ src: pathToFileURL(join(caps, `${scene}-${theme}.png`)).href, caption }))
        await tab.call((t, l) => layout(t, l), theme, list)
        await tab.shot(join(out, `${name}-${theme}.png`))
      }
    }
  } finally {
    await tab.close()
  }
}

async function render(page, width, height, scale, out) {
  const [file, hash] = page.split('#')
  const tab = await openChrome()
  try {
    await tab.open(`${pathToFileURL(resolve(file)).href}${hash ? `#${hash}` : ''}`, [Number(width), Number(height)], Number(scale))
    await tab.shot(join(real(dirname(resolve(out))), basename(out)))
  } finally {
    await tab.close()
  }
}

/** Real paths, so printed names are relative to the repo even under a symlinked /tmp. */
const real = (dir) => (mkdirSync(dir, { recursive: true }), realpathSync(dir))
const [command, ...args] = process.argv.slice(2)
if (command === 'captures') await captures(real(args[0]), real(args[1]), args.slice(2))
else if (command === 'images') await images(real(args[0]), real(args[1]))
else if (command === 'render') await render(...args)
else throw new Error('usage: node shoot.mjs captures <bundle dir> <captures dir> [scene…] | images <captures dir> <images dir> | render <page.html[#hash]> <w> <h> <scale> <png>')
