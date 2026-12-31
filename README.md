# termdeck

[![npm](https://img.shields.io/npm/v/@kiril6/termdeck?label=npm)](https://www.npmjs.com/package/@kiril6/termdeck)
[![Latest release](https://img.shields.io/github/v/release/kiril6/termdeck?label=release)](https://github.com/kiril6/termdeck/releases/latest)
[![npm downloads](https://img.shields.io/npm/dm/@kiril6/termdeck?label=downloads)](https://npm-stat.com/charts.html?package=@kiril6/termdeck)
![License: MIT](https://img.shields.io/badge/license-MIT-green)
![Node ≥20](https://img.shields.io/badge/node-%E2%89%A520-brightgreen)
![Platforms: macOS · Windows · Linux](https://img.shields.io/badge/platform-macOS%20%C2%B7%20Windows%20%C2%B7%20Linux-blue)
[![smoke](https://github.com/kiril6/termdeck/actions/workflows/smoke.yml/badge.svg)](https://github.com/kiril6/termdeck/actions/workflows/smoke.yml)
[![e2e](https://github.com/kiril6/termdeck/actions/workflows/e2e.yml/badge.svg)](https://github.com/kiril6/termdeck/actions/workflows/e2e.yml)

**A local dashboard for running AI coding agents side by side.**

termdeck runs Claude Code, Codex, Gemini and your own shells as windows in your browser, each agent in its own git branch so they never overwrite each other. It shows at a glance which agent is working, which is waiting for you, and which needs your approval — then lets you review its changes and merge them. Everything runs on your own machine: no cloud, no account, no API keys.

![termdeck: three agents in separate git worktrees; one asks for approval, it is approved from the agent queue, its changes are reviewed and merged behind a passing test](https://raw.githubusercontent.com/kiril6/termdeck/master/docs/screenshots/hero.gif)

<sub>Three agents, each in its own worktree → one blocks on a permission prompt → approve it from the agent queue → review the diff → merge behind a passing `npm test`. Sample repo; agent events sent through termdeck's [hook API](docs/agent-hooks.md).</sub>

**[Try the live demo](https://kiril6.github.io/termdeck/app/?demo)** (UI only, no install) · [Showcase](https://kiril6.github.io/termdeck/) · [All features](FEATURES.md)

<a href="https://www.producthunt.com/products/termdeck/reviews/new?utm_source=badge-product_review&utm_medium=badge&utm_source=badge-termdeck" target="_blank"><img src="https://api.producthunt.com/widgets/embed-image/v1/product_review.svg?product_id=1317095&theme=light" alt="termdeck - A&#0032;local&#0032;dashboard&#0032;for&#0032;running&#0032;AI&#0032;coding&#0032;agents&#0032;side&#0032;by&#0032;side&#0046; | Product Hunt" style="width: 250px; height: 54px;" width="250" height="54" /></a>

[Quick start](#quick-start) · [Agent loop](#the-agent-loop) · [Phone](#away-from-your-desk) · [Security](#security-model) · [Features](#features) · [Install](#install-and-run) · [Configuration](#configuration) · [Shortcuts](#keyboard-shortcuts)

---

## Quick start

```bash
npx @kiril6/termdeck
```

Needs **Node.js 20+**. It opens **http://127.0.0.1:3000** in your browser (`localhost:3000` redirects there). Optional: install **tmux** (a terminal session manager that keeps shells alive across restarts; `brew install tmux` / `sudo apt install tmux`) so shells survive a server restart. Other ways to install are [below](#install-and-run).

> **Install as a desktop app:** the installed app is only a window onto the running server, and it is tied to one address. So run termdeck from login on a fixed, uncommon port. Not 3000: dev servers often take it, and the app would then open their page instead.
>
> ```bash
> npm i -g @kiril6/termdeck
> termdeck autostart install --port 17300   # starts it now and at every login (macOS, Linux)
> termdeck open                             # opens http://127.0.0.1:17300, signed in
> ```
>
> Then click the install icon in the address bar (Chrome, Edge) or use *File → Add to Dock* (Safari). termdeck opens in its own window without tabs or address bar. On Windows, autostart isn't available: run `termdeck --port 17300` and keep it running. Already installed on `:3000`? Keep that port (`--port 3000`): a new one is a new address (⌘K → *Export / Import settings* moves your setup). Details in [FEATURES.md](FEATURES.md).

---

## Why termdeck

- **Built for agents.** One git worktree per agent (its own checkout of your repo on its own branch, so agents can't overwrite each other), a single queue showing who needs you, one-click approvals, review and merge — the whole loop in one place.
- **Private by default.** Bound to `127.0.0.1`. Your shells and their output never leave your machine: no telemetry, no cloud service.
- **Zero setup.** One command. A handful of npm packages (Express, ws, node-pty, xterm.js), installed automatically, no compiler needed. Works offline after install.
- **A real GUI.** Free-floating, resizable windows, projects, a file tree and 24 themes — not a grid of panes you drive by keyboard.

|  | termdeck | tmux / terminal tabs | Browser terminals (ttyd, wetty) |
|---|---|---|---|
| Layout | Floating windows, projects, file tree | Panes inside one terminal | One terminal per page |
| Knows which agent needs you | ✅ working / waiting / needs approval | — | — |
| Worktree per agent → review → merge | ✅ built in | By hand | — |
| Answer an agent's permission prompt from a list | ✅ Claude Code, Codex, Copilot (via hooks) | — | — |

termdeck uses tmux under the hood when it's installed, so you keep tmux's durability and get the dashboard on top.

[Compare termdeck with Claude Squad, Conductor, Vibe Kanban and tmux + Git](docs/comparison.md) for agent support, approvals and session recovery.

---

## The agent loop

**1. Launch.** Palette (`⌘K`) → *New agent task…*: pick the repository (each project remembers its own), a branch name, an agent and a prompt. termdeck creates a **git worktree** in a sibling `<repo>-worktrees/` folder and opens it as its own project tab with the agent running in it.

**2. Watch.** Every agent tab shows its state — green *working*, amber *waiting on you*, red *needs approval* — and the **agent queue** lists all of them across projects, most urgent first. If two agents change the same file, the **conflict radar** warns you before merge time.

![Agent queue: one agent needs approval for a command, one is waiting, one is working; two of them change the same lines of client.js](https://raw.githubusercontent.com/kiril6/termdeck/master/docs/screenshots/agent-queue.png)

**3. Unblock.** With the optional [agent hooks](docs/agent-hooks.md) (small scripts your agent CLI runs to report what it's doing; `termdeck hooks install` sets them up and asks first), the queue shows the exact command an agent wants to run with **Approve / Deny** buttons. When Claude Code asks a question or wants a plan approved, the row becomes a card: pick an option (or type an answer), or review the plan and approve it or keep planning. termdeck never answers on its own — only when you click, or through an allow-rule you created yourself (a saved pattern such as `npm test` that may run without asking). When several requests wait for one terminal (parallel sub-agents do ask at the same time), the row shows *1 of N* and each is answered on its own.

**Your own scripts** can use the same queue: `termdeck ask "Deploy?"` waits for Approve / Deny, `termdeck notify "Tests failed"` alerts you, and `termdeck status --label PROJ-123` labels the window ([how](docs/agent-hooks.md#events-from-your-own-scripts)).

**4. Review.** *Review agent changes…* shows a read-only diff of everything the agent changed since its branch was cut — committed and uncommitted work in one view. *Run check…* runs your test command in the worktree and shows pass or fail next to the diff (the last result is still there when you reopen it, and is marked out of date once the agent changes more), and files that run code or carry secrets (lockfiles, CI config, `.env`) are flagged for a closer look. Select lines to comment on them, then *Send N comments to agent…* types them all into the agent's terminal as one message, each with its file and lines; nothing runs until you press Enter.

![Read-only diff of an agent's worktree: a passing check above the files added and modified, then the unified diff](https://raw.githubusercontent.com/kiril6/termdeck/master/docs/screenshots/review-changes.png)

**5. Land.** *Finish agent task…* merges the branch or opens a pull request, optionally after a check like `npm test` that must pass first. Each option says why when it isn't available. Removing the worktree is a separate opt-in, and git still refuses to delete unmerged work.

![Finish agent task dialog: merge into main, run npm test first, keep the worktree](https://raw.githubusercontent.com/kiril6/termdeck/master/docs/screenshots/finish-task.png)

**Supported agents:** Claude Code, Codex, Gemini, Copilot, Cursor Agent, OpenCode, Qwen Code, Antigravity, Aider, Rovo CLI — or any CLI you add as a preset. Hooks report exact state for Claude Code, Codex, GitHub Copilot CLI and Gemini CLI (checked on real turns; Gemini's interactive notification event is not verified); Approve / Deny works with Claude Code, Codex and Copilot. Without hooks, termdeck estimates state from terminal output.

---

## Away from your desk

Agents block on approvals while you're elsewhere. Two optional pieces cover that, and both stay off unless you set them up:

1. **Reach it from your phone** over [Tailscale Serve](docs/remote-access.md) (private to your devices; the server keeps listening only on your own machine) or an SSH tunnel. Remote access turns the access token on.
2. **Get pinged** when an agent needs you: set `TD_NOTIFY_URL` to an [ntfy](https://ntfy.sh) topic or any webhook. Tap the push, land on that terminal, tap **Approve**.

```bash
TD_ALLOWED_HOSTS=mybox.tail1234.ts.net TD_NOTIFY_URL=https://ntfy.sh/my-unguessable-topic npx @kiril6/termdeck
tailscale serve --bg 3000
```

Needs the [agent hooks](docs/agent-hooks.md) for Approve and the exact state. Alerts leave out the command unless `TD_NOTIFY_DETAIL=1`. Full steps: [remote access](docs/remote-access.md).

Leaving a long run behind? Turn on **Keep awake while agents work** (`⌘K`, off by default) and the computer running termdeck won't idle-sleep while a hooked agent is working (macOS and Linux; closing the lid still sleeps it). An agent waiting for your approval is not working, so the computer may sleep 5 minutes after it asks.

---

## Security model

termdeck spawns real shells, so it is locked down by default:

- **It never answers for you.** An agent's permission prompt is only answered when you click Approve, or by an allow-rule you created for that repo. Rules are off by default, and a hard deny-list (`rm -rf`, `sudo`, force-push, curl-to-shell, reading secrets…) can never be allowed automatically. The deny-list is a safety net, not a sandbox. Every decision, manual or by rule, is recorded in an audit log ([details](docs/agent-hooks.md)).
- **Secrets are redacted on the way out.** Known secret shapes (API keys, GitHub/AWS/Slack/npm tokens, JWTs, private keys, `Authorization:` headers, `user:pass@` URLs, `NAME_TOKEN=value` lines) become `[REDACTED]` in session logs, the approval audit log, webhook detail and *Save output* (a separate *unredacted* item keeps the raw text; `TD_REDACT=0` turns it off on the server). Pattern based, so a best effort, not a guarantee.
- **Local only.** The server listens on `127.0.0.1` ("loopback"), so nothing else on your network can reach it.
- **Only your browser drives it.** Other programs on the same computer can reach a loopback port too (another user account, or an agent running inside termdeck), so the browser signs in once: the tab termdeck opens on start, or `termdeck open`, carries a link that sets a cookie. The secret lives in `~/.termdeck/token` (readable only by you) and survives restarts, so this happens once per browser. Terminals never get it: each gets its own `TD_HOOK_AUTH`, which can only report events for that terminal. Approvals are a guard against mistakes, not a sandbox: an agent that can already run arbitrary code as you can read your files, so use your agent CLI's own sandbox for untrusted work.
- **Blocks malicious web pages.** Every API call and WebSocket is rejected unless its `Origin` and `Host` headers resolve to a known localhost name (or a `TD_ALLOWED_HOSTS` entry). This blocks cross-site and DNS-rebinding attacks, so a website can't connect to your shells or read your files.
- **Token when exposed.** Bind to another address (`HOST=0.0.0.0` or a specific IP) and termdeck prints a warning and a tokenized URL (`/?t=…`). Opening it once sets a cookie for that browser; everything else gets 401. In this mode each restart creates a new token. For several users or the internet, put real authentication in front of it.
- **Nothing phones home.** No telemetry, no CDN (xterm.js is served locally), no cloud service.

See also [Known limits](#known-limits). Found a vulnerability? Report it privately, see [SECURITY.md](SECURITY.md) (it also lists everything termdeck stores and how to remove it).

---

## Features

**Terminals & layout**
- Floating, draggable, resizable windows; snap and glue windows together, tabs per window.
- **Named layouts:** palette → *Save layout as…* / *Restore layout…* saves the whole workspace (projects, windows, tabs, folders) under a name in `~/.termdeck/layouts.json`; restoring starts fresh shells in the saved folders and never relaunches agents.
- **Reopen closed window** (palette): the last window you closed, back in the same place with its name and folders, in fresh shells.
- **Terminal font and size** (palette → *Terminal font…*), applied live to every terminal; use any installed font, including a Nerd Font for starship / powerlevel10k glyphs.
- **Layouts:** click *Tile* to auto-tile, or its **▾** for a fixed grid (1×1, 2×1, 1×2, 2×2, 3×2), *Restore minimized* and Fullscreen (also in the palette's *Layout* tab) — extra windows are minimized, not closed. `⌥1`–`9` jumps to the Nth window.
- **Live overview:** the toolbar *Sessions* button → *Grid* (or palette → *Live overview*) shows a read-only tile per session across all projects with its latest output and state, most urgent first (needs approval, waiting, working, idle); an *All | Active* filter hides idle sessions; click a tile to jump to it.
- **Search all output** (palette, or *Search output* in the Live overview): find text in the history of every open terminal, across all projects, and jump to the line.
- **Projects** group windows; each remembers its folder. A **file tree** (`⌘B`, drag its edge to resize) with a *Find files…* box (`/`) that searches names across the whole project root, and a built-in file viewer (text, Markdown, CSV tables, images, PDF, audio and video); its ⋯ menu has **Follow focused terminal**, which reveals the focused window's live folder in the tree.
- **Live working directory, git branch (with a `*` for uncommitted changes), last command and dev-server port** in every window's footer (a globe icon opens the port when running locally; right-click for Copy URL / Stop server), clickable links (plain URLs and OSC 8 hyperlinks, which open in a new tab) and `file:line` paths, search the terminal's history, GPU-accelerated rendering. The folder needs no setup; an [optional shell snippet](docs/shell-integration.md) makes it update at once and gives exact exit codes, so a failed `npm test` is flagged too.
- **Version, What's new and update check:** the version shows in the footer and Help; Help → *What's new* lists the changelog offline, a one-time toast appears after an upgrade, and *Check for updates* asks npm only on request (click, Enter or Space).
- 24 themes (17 dark, 7 light), per terminal or for the whole dashboard, all with readable text (WCAG AA contrast).
- **Import / export themes** (palette): bring in an iTerm2, Alacritty or TermDeck JSON theme, or save yours as JSON. Imported themes get readable dashboard colours.
- **Export / import settings** (palette): theme, font, snippets, SSH hosts and AI CLI presets in one JSON file, for another browser or a backup.
- **Keyboard and screen readers:** window and project tabs, dock chips, footer buttons, the file tree, menus (`Shift+F10` on a tree row) and palette Edit / Delete (`→` on a result) work from the keyboard. Move or resize a window with ⌘K → *Move or resize window*; a toast has its own dismiss button. Dialogs keep Enter and Esc to themselves, and the palette, dialogs and toasts work with screen readers.
- **Phone layout:** on a screen 600 px wide or less, every window fills the screen; switch between them from the dock.
- **Install as a desktop app (PWA):** Chrome and Edge show an install icon; Safari uses *File → Add to Dock*. It opens in its own window without tabs or address bar. It needs the running server on one fixed address: after `npm i -g @kiril6/termdeck`, `termdeck autostart install --port 17300` runs it now and at every login on an uncommon port (dev servers often take 3000); `termdeck open` then opens it signed in. With `npx` or a project install it works the same while the server runs, but you start it yourself each time on the same port (`PORT=17300 npx -y @kiril6/termdeck@latest`): there is no start-at-login, and with the server down the window shows a browser error.

![Four terminals tiled with the file tree open, in the GitHub Light theme](https://raw.githubusercontent.com/kiril6/termdeck/master/docs/screenshots/workspace-light.png)

**Sessions**
- **Survive a browser refresh** — the shell keeps running and its output is replayed when you reconnect.
- **Survive a server restart** with tmux installed. Agent tabs relaunch in resume mode after a reboot.
- Run a command on start, save SSH hosts, choose a shell per tab.

**Agents**
- One-click agent presets, worktree per task, agent queue, conflict radar, Approve / Deny, review, finish.
- **Send to agent** — select code in the file viewer, a diff or terminal output, and send it with its `path:line` reference to an agent's prompt (typed, never run).
- **Tabs named after the session:** a tab you haven't renamed shows Claude Code's own session name (set it with `/rename`).
- **Token totals** as reported by Claude Code and Codex, per agent and per project.
- **Plan limits** — how much of Claude Code's 5-hour and weekly limits is used, when they reset, and one alert if you are about to run out. [Turn it on](docs/agent-hooks.md#plan-limits).

**Productivity**
- Command palette (`⌘K`), snippets, broadcast input to every shell in a project, safe multi-line paste.
- Drop files on a terminal or paste a screenshot into it: the path is typed for your agent, ready to send.
- **Phone alerts:** set `TD_NOTIFY_URL` (e.g. an [ntfy](https://ntfy.sh) topic) and get a push when an agent is blocked on an approval — tap it to open that terminal. [Setup](docs/remote-access.md#phone-notifications).
- Notifications when a background command finishes or fails, an agent needs you, or a program [asks for one](docs/agent-hooks.md#notifications-without-hooks) — in-app, and native when the window isn't focused. Snooze them for 30 min, 1 h or until you resume (⌘K → *Snooze notifications*): toasts, native alerts and the phone webhook pause, the agent queue keeps working. Missed one? *Sessions → History* keeps the last 100, and `⌘⌥Y` jumps to the newest unread.
- A first-run tour, and a game to play while a long command runs (Dino or Snake, each remembers its best score).

**Privacy & effects**
- **Privacy shield** (`⌘⌥X`, or the top bar's *Privacy* button) — for screen sharing and streaming: covers every terminal, file view and the file tree with a plain panel, a strong blur or Matrix rain, and can blur window names and commands too. Shield one tab or a whole project instead; a script can cover its own pane with `printf '\ePtmux;\e\e]7777;shield\a\e\\'`. Optional walk-away shield after 2, 5 or 10 idle minutes. It's a visual cover, not security.
- **Working effect** (off by default) — Matrix rain behind the text, a blur or a cover over a terminal while its agent works; *Cover this tab now* hides any tab until you press a key.
- **Matrix rain background** (off by default) — falling characters behind the windows that speed up while agents work and calm down when one waits for you. Pixel pets come out on it when you're idle.
- Everything in plain words in one dialog: palette → *Privacy & effects…*.

**Every feature, in detail: [FEATURES.md](FEATURES.md).**

---

## Install and run

| Way | Command | When |
|---|---|---|
| Run once | `npx @kiril6/termdeck` | Trying it out (npx may reuse a cached copy — see [Updating](#updating)) |
| Install globally | `npm i -g @kiril6/termdeck`, then `termdeck` | Daily use; needed for `termdeck autostart` |
| Clone | `node install.js && npm start` | Contributing, or trying unreleased changes |

- **tmux (recommended):** with tmux installed, shells run inside it and survive a server restart or crash. Without it everything else works. Not available on Windows; `NO_TMUX=1` turns it off.
- **Browser:** it opens automatically, already signed in. Disable with `--no-open` / `NO_OPEN=1`, pick one with `BROWSER` (e.g. `BROWSER=firefox`). Another browser, or a bookmark to a fresh one, shows a *link this browser* page: run `termdeck open` once.
- **Port:** defaults to 3000 and moves to the next free port if that's taken. A new port is a new browser address, so windows and settings saved on the old one don't show there: termdeck remembers the last port and says so in the console and in the app when it lands elsewhere, and ⌘K → *Export / Import settings* moves them. `--port 4000` / `PORT=4000` pins it.
- **No compiler needed:** `node-pty` ships prebuilt binaries for macOS, Windows and Linux (x64/arm64).

### CLI commands

```bash
termdeck [options]             # start the server (--port <n>, --host <h>, --no-open, -v, -h)
termdeck open                  # open the running dashboard in your browser, signed in (--no-open: print the link)
termdeck doctor                # check Node, node-pty, shell, tmux, git, ports (offline)
termdeck ask "Deploy?"         # from a script in a termdeck terminal: wait for Approve / Deny (also: notify, status)
termdeck hooks install         # wire Claude Code, Gemini CLI, Codex and Copilot hooks (also: uninstall, --dry-run, --yes)
termdeck autostart install     # start termdeck at login via launchd/systemd (also: uninstall, --port, --dry-run)
termdeck uninstall             # remove hooks, start-at-login, termdeck's tmux sessions and ~/.termdeck (--dry-run, --yes)
```

- **`termdeck doctor`** checks this machine without starting anything — Node version, node-pty, shell spawning, tmux (≥ 3.2 for agent hooks), git, free ports, network exposure and invalid `TD_*` settings — and prints a fix next to each problem. Exit code 0 = all good, 1 = warnings or failures.
- **`termdeck hooks install`** sets up [agent hooks](docs/agent-hooks.md) for Claude Code, Gemini CLI, Codex and GitHub Copilot CLI: merges into your existing config, backs it up first, and `--dry-run` previews without writing.
- **`termdeck autostart install`** adds a launchd agent (macOS) or systemd user unit (Linux) so the dashboard starts at login, without root. Needs a global install or a clone. Details: [docs/autostart](docs/autostart).

### Configuration

Set via environment variable; `--port`, `--host` and `--no-open` also exist as flags (flags win). Invalid, zero or negative values for `TD_GRACE_MS` and `TD_BUFFER` fall back to the defaults.

| Variable / Flag | Default | Description |
|---|---|---|
| `PORT` / `--port <n>` | `3000` | Port to listen on. If unset, moves to the next free port; if set, waits up to 5 s for it, then exits. |
| `HOST` / `--host <addr>` | `127.0.0.1` | Bind address. Non-loopback uses a random per-start access token (`/?t=…`) instead of the local one. |
| `NO_OPEN` / `--no-open` | `0` | `1` = don't open the browser on start. |
| `BROWSER` | *(default)* | Browser to launch (e.g. `Google Chrome`, `firefox`). |
| `NO_TMUX` | `0` | `1` = plain shells even if tmux is installed. |
| `TD_GRACE_MS` | `60000` | How long a shell stays alive after the browser disconnects (ms). |
| `TD_BUFFER` | `1000000` | Output replayed on reconnect, per terminal (bytes). |
| `TD_MAX_PANELS` | `64` | Maximum live terminals on the server. Never blocks reattaching. |
| `TD_EDITOR` | `code` | Executable for the file tree's *Open in editor*. |
| `TD_CHECK_TIMEOUT` | `600` | Seconds a check may run: in *Finish agent task* (landing is blocked after that) and in *Run check…* in the review view. |
| `TD_LOG_DIR` | *(none)* | Write session logs (and the approval audit log) here. Off by default. |
| `TD_REDACT` | on | `0` stops redacting known secret shapes in session logs, the approval audit log and webhook detail (#226). |
| `TD_ALLOWED_HOSTS` | *(none)* | Extra exact hostnames for a reverse proxy (e.g. `tailscale serve`). Switches to a per-start access token. |
| `TD_NOTIFY_URL` | *(none)* | Webhook POSTed when an agent needs you (ntfy-ready). Also `TD_NOTIFY_EVENTS` (default `permission_request`; add `notify` to forward `termdeck notify`), `TD_NOTIFY_DETAIL=1` (include the command). See [remote access](docs/remote-access.md#phone-notifications). |
| `XDG_CONFIG_HOME` | `~/.config` | Linux only: where `termdeck autostart install` writes its systemd user unit (`systemd/user/termdeck.service`). |

### Updating

The running version is shown in the app's **? Help** panel; see [Releases](https://github.com/kiril6/termdeck/releases) for what's new.

- **Global install:** `termdeck update` installs the latest release with npm and, if you set up start-at-login, restarts that service in place (same port, nothing to retype). It asks first; `--check` only reports, `--dry-run` shows the commands, `--yes` skips the question. Then reload the app window (`⌘R` / `Ctrl+R`): an update is *new package → restart the server → reload the window*, because the window only shows what the server serves. Shells keep running through the restart only if tmux is installed.
- **Without autostart (or on Windows):** `termdeck update` installs the package and tells you to stop termdeck (`Ctrl+C`) and start it again with the same `--port`: a different port is a different address, so your saved windows and projects don't show (⌘K → *Export / Import settings* moves them).
- **npx** caches, so force a fresh copy: `npx -y @kiril6/termdeck@latest` (stop the running one first). `termdeck update` doesn't apply: there is no installed copy to replace.
- **Installed in a project (`npm i @kiril6/termdeck`):** `npm update @kiril6/termdeck` in that project, then restart. `termdeck update` only updates the global install.
- **Clone:** `git pull && node install.js && npm start`

### Platform notes

- **Windows:** needs Windows 10 1809+ (ConPTY). Defaults to `powershell.exe`. No tmux, so shells don't outlive the server.
- **Linux:** uses the `@homebridge/node-pty-prebuilt-multiarch` prebuilt. If none exists for your distro/arch, `node install.js` compiles it, which needs `build-essential python3`. *Reveal in file manager* uses `xdg-open` (`xdg-utils`).
- **Shells won't start?** Run `termdeck doctor`, or open **http://localhost:3000/debug** while the server runs — both try each shell and show exactly what failed.

### Running it somewhere else

termdeck is a local tool: a Node process that spawns real shells. Static hosts (GitHub Pages, Netlify) can't run it — opened that way it falls back to a UI-only demo. To use it from another device, keep the default local-only bind and use a tunnel such as Tailscale Serve or SSH: see [docs/remote-access.md](docs/remote-access.md).

---

## Known limits

What termdeck does *not* do, so none of it is a surprise:

- **Reboots end shells.** tmux keeps shells alive across a server restart or crash, not a machine reboot. Layout and projects come back; the processes don't — except agent tabs, which relaunch their CLI in resume mode (Claude, Codex, Gemini, Copilot, or your own resume command).
- **Agent state is a guess unless you install the hooks.** Without [agent hooks](docs/agent-hooks.md), "waiting" and "needs approval" come from output heuristics (idle time, a prompt pattern). The hooks are checked against each CLI's documented payloads, not yet against every CLI version.
- **Approve / Deny needs the hooks.** It works with Claude Code, Codex and GitHub Copilot CLI; without hooks termdeck can only jump you to the prompt. See the [security model](#security-model).
- **Remote access exposes a real shell.** The access token is a per-start secret, not multi-user auth. Keep the default local-only bind, or use a tunnel.
- **Limits:** 12 terminals per project, 10 projects, 64 live terminals server-wide (`TD_MAX_PANELS`).
- **Windows is best-effort.** It works through ConPTY, but without tmux shells don't outlive the server, the working-directory badge shows the spawn directory, and there is no git branch badge. CI checks install, the CLI, a real shell spawn and the platform-neutral tests there; the full suite runs on Linux and macOS.
- **The hosted demo has no backend** — a fake shell, no real terminals or files.
- **Viewer:** the Markdown viewer is not full CommonMark (no nested lists or reference links); clickable paths only link files that exist, and only in live mode.
- **Worktrees are kept until you remove them.** *Finish agent task* removes a worktree only if you opt in.

---

## Keyboard shortcuts

On Windows/Linux, `⌘` = `Ctrl` and `⌥` = `Alt`. Press `?` in the app for the full list.

<details>
<summary>Show all shortcuts</summary>

> **Why some shortcuts use `⌥` (Alt).** The browser reserves the plain combos (`⌘T` opens a browser tab, `⌘W` closes it, `⌘L` jumps to the address bar…) and a web page can't override them, so those actions use `⌘⌥…` / `Ctrl+Alt+…` instead.

**Global**

| Action | Shortcut |
|---|---|
| Command palette | `⌘K` |
| New terminal | `⌘⌥T` |
| New log panel | `⌘⌥L` |
| New project | `⌘⇧M` |
| Next / previous project | `⌘⇧]` / `⌘⇧[` |
| Search sessions | `⌘F` |
| Toggle directory tree | `⌘B` |
| Tile all windows | `⌘⌥⇧T` |
| Jump to the Nth window of the project | `⌥1`–`⌥9` (`⌘⌥1`–`9` also inside a terminal) |
| Broadcast input to all shells | `⌘⌥B` |
| Play game (Dino / Snake) | `⌘⌥G` |
| Jump to the latest unread notification | `⌘⌥Y` |
| Privacy shield on / off | `⌘⌥X` |
| Open directory | `⌘⇧O` |
| Open file | `⌘⌥O` |
| New agent task | `⌘⌥R` |
| Review agent changes | `⌘⌥D` |
| Save snippet | `⌘⌥S` |
| Theme picker | `⌘⇧P` |
| Toggle pixel pets | `⌘⌥P` |
| Close focused window | `⌘⌥W` |
| Minimize focused | `⌘⌥M` |
| Maximize / restore focused | `⌘⌥⇧M` |
| Toggle fullscreen | `F11` |
| Help | `?` |

**Tabs (in the focused window)**

| Action | Shortcut |
|---|---|
| New tab | `⌘⌥A` |
| Next / previous tab | `⌘]` / `⌘[` |

**In a terminal**

| Action | Shortcut |
|---|---|
| Find in terminal | `⌘F` |
| Font size up / down / reset | `⌘+` / `⌘-` / `⌘0` |

`⌘F` searches the focused terminal; with no terminal focused it filters sessions. In tmux-backed terminals it searches the history tmux keeps. To search every terminal at once: palette → *Search all output…*.

</details>

---

## Architecture

No framework beyond Express, no build step.

| File | Role |
|---|---|
| **`server.js`** | Entry point: loads `node-pty`, wires Express and the `ws` WebSocket server, picks the port. |
| **`scripts/sessions.js`** | The terminals: one WebSocket per terminal, keyed by a client-supplied `id`, backed by a PTY (inside tmux when available). On disconnect the PTY is **not** killed — a grace timer holds it so reconnecting replays the buffer. |
| **`scripts/http-security.js`**, **`*-api.js`** | Sign-in token, headers and the Origin/Host guard; the HTTP routes by area (files, layouts, git, agent events and approvals). |
| **`public/index.html`** + **`js/`** + **`app.css`** | The frontend: markup in `index.html`, JS in `public/js/` (plain scripts, one per area), styles in `app.css`. No bundler. xterm.js is served locally from `node_modules`. State is saved to `localStorage`. |
| **`install.js`** | One-shot installer that picks the right prebuilt `node-pty` for your platform. |

**Core invariant:** *disconnect ≠ kill, reconnect replays the buffer.* Any change to the WebSocket lifecycle must preserve it.

---

## Feedback and contributing

termdeck has no telemetry, so the only way to know what works for you is if you say so. Questions, ideas, or just "I use it for X" → [Discussions](https://github.com/kiril6/termdeck/discussions). Bugs → [Issues](https://github.com/kiril6/termdeck/issues/new/choose).

Contributions are welcome — see [CONTRIBUTING.md](CONTRIBUTING.md) for the ground rules (dependency-light backend, no build step, the reattach invariant) and the dev loop. New here? Try a [good first issue](https://github.com/kiril6/termdeck/issues?q=is%3Aopen+label%3A%22good+first+issue%22).

If termdeck is useful to you, a ⭐ helps others find it. Support development: <a href="https://ko-fi.com/K3K2X0ERJ"><img src="https://ko-fi.com/img/githubbutton_sm.svg" alt="ko-fi" align="absmiddle" /></a>

## License

MIT — see [LICENSE](LICENSE).

termdeck is an independent project. It is not affiliated with or endorsed by Anthropic, OpenAI, Google, GitHub or the makers of the other tools it launches; their names are used only to say what it works with.
