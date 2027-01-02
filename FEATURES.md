# Features

Single source of truth for what the TermDeck does. **Keep this current:**
any change that adds, removes, or alters user-facing behavior must update this file in
the same change (see the rule in `CLAUDE.md`).

Legend: 🖥️ frontend (`public/index.html` + `js/` + `app.css`) · 🔌 backend (`server.js`, `scripts/`) · 🖥️🔌 both ·
📄 docs and tooling

---

## Terminals & windows
- 🖥️ Floating, draggable, resizable terminal windows; minimize, maximize, tile into a grid. Resize from any of the four edges or four corners (dragging the top/left edge keeps the opposite edge anchored); the dragged edge snaps to neighbouring windows' edges (with an alignment guide) and stays within the desktop bounds. Move and resize work with touch as well as mouse (pointer events).
- 🖥️ **Import projects from a folder** — choose immediate Git or Node project folders from the command palette. Worktree folders and symlinks are skipped, and the 10-project limit applies.
- 🖥️ **Glue two windows (🔒)** — drag a window against another (the edge-snap already lines them up) and a
  small lock appears on the shared edge when you hover it. Click to **lock the pair**: they then move together
  and dragging the shared edge grows one window while shrinking the other; click again to unlock. Pairs only
  (locking a window re-pairs it), and touching means facing edges within 10px overlapping ≥40px. Glued pairs
  get an accent outline and don't screen-snap. Glue is remembered while a window is minimized/maximized but only
  acts when both are visible, unmaximized, in the same project and still touching; resizing another edge until
  they part unlocks. Saved with the layout (`glue` = partner id in `td.state.v5`). On touch (no hover) the lock
  appears for 4s when a drag/resize ends against another window, or when you tap on a shared edge; it is
  larger on coarse pointers.
- 🖥️ Multiple tabs (shells) per window with a scrollable tab strip. Use `Tab` to reach a tab name or its close button and `Enter` or `Space` to activate it. **Double-click a tab name or press `F2` to rename it.** The tab count, custom names and selected tab in each window persist across reloads (`localStorage`).
- 🖥️🔌 **Agent session names on tabs (#285)** — a tab you have not renamed shows Claude Code's own session name: the one you set with
  `/rename`, else the one it gives itself. Also in the dock chip (after the window's name), the agent queue, the Live overview, the
  notification history and the filter. **A name you gave the tab always wins**; when Claude Code exits the tab is *tab N* again.
  No hooks needed: the name is read from the terminal title (`✳ <name>`), so `CLAUDE_CODE_DISABLE_TERMINAL_TITLE` turns it off. In tmux shells
  the server reads the title with its 1.5 s folder poll. Cut to 60 characters, shown as text, blurred by the privacy shield like any
  tab name. **Other CLIs are not supported**: the titles of Codex (folder), Gemini CLI (status and folder), Copilot CLI (what it is doing) and
  Antigravity (none) are not session names (checked on Codex 0.178.0, Gemini 0.74.0, Copilot 1.0.124, Antigravity 1.5.20).
- 🖥️ Read-only **log panels** (`⌘⌥L`) — mirror output with input disabled.
- 🖥️ Per-terminal **font zoom** — `⌘+` / `⌘-` / `⌘0`; PTY re-fits to the new size.
- 🖥️ **Option/Alt+←/→ jumps a word** in the shell line — sends `ESC b` / `ESC f` on macOS and `Ctrl+←/→` (`ESC[1;5D/C`) elsewhere,
  as xterm.js did itself before 6.0 dropped that mapping (it now sends `ESC[1;3D/C`, which most shells leave unbound).
- 🖥️ **Thin terminal scrollbar** — 10px, in the theme's line colour (hover/drag: muted), fades out when idle (xterm 6's own
  scrollbar, restyled). It stays under the window's resize edges, and the last text column ends where the bar starts.
- 🖥️🔌 **Named layouts** (#17) — palette → *Save layout as…* names the whole workspace (projects, windows with position/size,
  tabs, roots, folders); *Restore layout…* lists them (project/window counts, date) with a **×** to delete. Saving under
  an existing name asks before replacing. **Live:** stored server-side in `~/.termdeck/layouts.json` (0600, atomic
  write, max 50, `/api/layouts` behind `apiGuard` + cross-site rejection), shared by every browser on that server
  and by every server on the same home folder (each save re-reads the file first; a file that can't be parsed is
  kept as `layouts.json.corrupt-<time>` instead of being overwritten; the file carries a format `version`, and one
  written by a newer termdeck is read but never written back — the same for `approval-rules.json`);
  **demo:** `localStorage` (`td.layouts.v1`). A layout is **layout only** — restoring asks first, closes the open
  windows and starts **new shells** in the saved folders (new ids, so it never clashes with a live tmux session);
  running processes and output are not saved, and agent / resume commands are stripped so a restore can never launch an
  agent. Both commands sit in the palette's *Layout* category.
- 🖥️ **Reopen closed window** (#384) — palette → *Reopen closed window* brings back the last window you closed: place, size,
  name, project, theme and tabs with their folders, in **new shells** (closing a window still ends its shells). Run it again
  for the one before, up to 10. No command runs by itself: an agent tab comes back as a plain shell, and a notice offers to
  resume the agent on a click. If you typed something there first, the click does nothing and the notice comes back. A minimized window
  comes back open and a glued one unglued; if its project was deleted, it opens in the active project. Kept in memory only, so
  a page reload forgets the list. Not kept: a single closed tab in a window that stays open, and windows closed by deleting a
  project, finishing an agent task or restoring a layout.
- 🖥️ **Safe restore** (#305) — a window saved outside the current screen (a bigger monitor) is brought back into view,
  and unglued. Damaged saved state doesn't break boot: unreadable parts are skipped (or the app starts fresh), a toast
  says so, and a copy is kept in browser storage as `td.state.v5.bad`. A damaged named layout is refused before any
  window is closed.
- 🖥️ **Terminal font** — palette → *Terminal font…* sets the font **family** and default **size** (8–28 px) for every
  terminal, applied live to open ones and to new ones, saved to `localStorage` (`td.font.v1`). Any font **installed on the
  machine** works (nothing is downloaded or bundled, so it stays offline); the dialog explains installing a **Nerd Font**
  for starship / powerlevel10k glyphs. Blank fields restore the default (JetBrains Mono, 13). `⌘0` resets a terminal's
  zoom to this size. Also in the palette's *Settings* category.
- 🖥️ **Configurable scrollback** — palette → *Set scrollback…* sets how many lines of history each
  terminal keeps (default 8000, clamped 500–200000). Applies to new terminals and live to open ones;
  saved to `localStorage` (`td.scrollback.v1`). Bigger = long build/test logs survive; smaller = less
  RAM across many terminals.
- 🖥️ Custom right-click menu on terminals: Copy, Paste, Add loop… (agents only, #233), Find…, Select all, Clear, Save output…
  (native browser menu preserved on chrome/inputs; Paste hidden on read-only log panels). *Paste* also takes an image (#283).
- 🖥️ **Desktop right-click menu** — right-click the empty desktop (not a window, the tree or a control) for a launcher
  of the frequent actions instead of the browser's native menu: *New terminal · New agent task… · Open file… · Open
  directory…*, then only what can work right now — *Tile windows* (something to tile), *Restore minimized (N)*,
  *Broadcast input* (≥2 live shells), *Review agent changes… / Finish agent task…* (an agent-worktree project, live
  mode) — then *Toggle directory tree · Change theme… · Fullscreen · Command palette…*. Same actions and shortcut
  hints as the palette, nothing destructive, no submenus; snippets, SSH hosts and AI CLI presets stay in the palette.
- 🖥️ **Find in terminal** (`⌘F` when focused) — scrollback search with match highlighting and a
  result counter (xterm search addon). The current match is selected, so it shows in the theme's selection colour. `⌘F` with no terminal focused filters sessions instead.
  In a prompt or confirmation dialog, `⌘F` / `Ctrl+F` keeps focus in the dialog.
  In a tmux-backed terminal the browser holds only the rows on screen, so `⌘F` opens the *Search all output…* window for that one terminal and searches what tmux keeps (its last 2,000 lines by default).
- 🖥️🔌 **Search all output (#228)** — palette → *Search all output…*, or *Search output* in the Live overview: finds text in the history of
  **every open terminal**, in all projects, minimized windows and log panels included. Results are grouped by project and tab, newest first, each with
  the line after it (20 per tab, with a count of the older ones). *Match case* and *Regex* are optional. `↑` `↓` move through the results.
  Editing the query clears the previous results immediately, so ↓ cannot move focus to a stale match.
  A result opens its terminal, scrolled to the line with the match selected. A line the browser no longer holds opens in the dialog
  instead, with 100 lines around it and *Go to terminal*. Tabs under the privacy shield are not searched, and covering one hides its results.
  The history is read once, when the dialog opens. *How:* with tmux the browser holds only the rows on screen, so the server asks tmux
  (`GET /api/history?id=`, same guard as every route; only terminals open in termdeck, at most the last 20,000 lines each, nothing is stored).
  tmux itself keeps 2000 lines per shell unless you set `history-limit` in `~/.tmux.conf`. Without tmux the browser's own scrollback is searched.
  Matching always runs in the browser; a regex runs in a worker (`public/js/scan.js`) and is stopped after 2 seconds
  (Safari gives up on such a pattern by itself and reports no match).
  Measured: 12 terminals with 10,000 lines each, read and searched in about 0.3 s after you stop typing, on one Mac. Not searched: closed terminals, log files, agent transcripts. A regex needs the server, not a page opened from a file.
- 🖥️ **Clickable links** — URLs in output open in a new tab (xterm web-links addon). **OSC 8 hyperlinks**
  (`ls --hyperlink`, `gcc`, `rg`, `delta`…) work too: the real URL shows on hover, only `http(s)` and `mailto` open (other schemes are ignored).
- 🖥️ **Save output** — right-click → *Save output…* downloads the scrollback as a `.log`
  (xterm serialize addon; in a tmux-backed terminal the history tmux keeps, as plain text without colours, and the toast says so if only the screen could be read). Known secret shapes are replaced with `[REDACTED]` (#226, `public/js/redact.js`: API keys, GitHub/AWS/Slack/npm tokens,
  JWTs, private keys, `Authorization:` headers, `user:pass@` URLs, `NAME_TOKEN=value` assignments) and the toast says so; *Save output (unredacted)…* keeps the raw text.
- 🖥️ **GPU rendering** — WebGL renderer for every terminal on screen (up to 12 at once; browsers allow ~16 per page). Hidden terminals (other projects, minimized windows, background tabs) give theirs up when a shown one needs it, the one shown longest ago first. If the GPU drops a context (sleep/wake, driver reset), that terminal draws with the DOM renderer and gets WebGL back when shown again or a few seconds later. A failed attach is retried; only three failures in a row keep the page on the DOM renderer.
- 🔌 **Live working directory** — each window's cwd badge follows the shell as it `cd`s. The backend
  polls each shell's real working dir from the OS (~1.5s) and pushes it on change — no shell config
  needed. For an instant update, add the opt-in snippet for zsh, bash or fish from
  [docs/shell-integration.md](docs/shell-integration.md): it sends **OSC 7** on `cd` and termdeck looks right away (#34). The
  path in the sequence is ignored, so printed text can't fake a folder; a shell that already sends OSC 7 gets this without
  the snippet when it isn't in tmux. Linux reads `/proc/<pid>/cwd`; macOS runs one batched `lsof` for all shells;
  other platforms fall back to the spawn dir. The tree stays project-anchored (this answers
  "where is this shell?" on the shell itself, not by moving the sidebar).
- 🔌 **Git branch per window (#34)** — beside the folder in the window footer, and under each tile's header in the Live
  overview: the branch of the repository or worktree the shell is in, with a `*` when there are uncommitted changes
  (untracked files count; changes inside a submodule don't). A detached HEAD shows the short commit id; outside a
  repository there is nothing. A branch switch or a `cd` shows within about 2 s, an edited file within about 5 s while a
  terminal there prints something and 30 s otherwise; slow repositories are checked less often. Each folder and repository
  is looked at once however many terminals are in it, and only while a browser is attached. **It never runs anything a
  repository chose:** the branch is read from `.git/HEAD` without git, and `git status` runs with fsmonitor, index writes,
  submodules and fetching off. Where a repository's own config defines a filter, or `git` is missing or older than 2.26, the
  branch shows without the `*` (Git LFS set up the usual, global way is fine). Not on Windows (no live folder there).
  Branch names blur with the titles under the privacy shield. `scripts/git-watch.js`; `git-watch.test.js` runs it against
  hostile repositories.
- 🖥️ **Window uptime** — each window's footer ends with how long it has been open (`mm:ss`, then `Hh MMm`). One shared
  1-second clock updates only the windows you can see (not minimized, current project) and nothing while the browser tab
  is hidden; a window catches up the moment it shows. (It used to be one timer per window: 10 idle windows cost ~10
  layouts/s and ~3 % of the main thread; now ~1 layout/s and < 1 %.)

## Projects
- 🖥️ Group windows into project tabs. Focus a project name with `Tab` and switch with `Enter` or `Space`. Cycle projects with `⌘⇧]` / `⌘⇧[`.
- 🖥️ **Logo easter eggs** — hover the *TermDeck* brand and its glow fades in, then breathes slowly (a 3.2 s swell) while the pointer stays, and fades out from wherever it was when the pointer leaves. **Click** it for one brighter neon pulse (the wordmark tints to the accent colour and settles back, 1.5 s). **Double-click** it and the two squares of the mark orbit each other twice (1.5 s, eased, staying upright) and settle back. Only the glow's opacity moves, never its blur, so it stays smooth; breathing and both animations are off under `prefers-reduced-motion`.
- 🖥️ **Rename a project** by pressing `F2` on its name, double-clicking it or choosing **Rename** from the right-click menu. The same menu has **Move left / Move right** and **Delete project** (off while it is the only one).
- 🖥️ **Reorder projects** — hover a project tab and click the **‹** arrow at its left edge to move it one place left (not shown on the first tab), or use the right-click menu. The order is saved with the layout.
- 🖥️ After switching projects or moving a window to another project, window shortcuts target the frontmost visible window in that project. If it has no visible windows, Add tab and Close window do nothing.
- 🖥️ **Limits:** 12 terminals per project, 10 project tabs (keeps one browser tab responsive).
- 🖥️ Directory sidebar / tree (`⌘B`) — **real filesystem** listing via `/api/ls` (dirs first, dotfiles
  hidden by default), rooted at the **active project's** root and lazy-expanding dirs on click. Per-row actions:
  a dir's **＋** opens a new terminal there (`createSession` at that path); clicking a file's name opens
  the **in-app file viewer** (`/api/read` → overlay showing the text; binary files and >2 MB files are
  handled gracefully; a named pipe, socket or device is refused with 400 instead of being opened — opening a FIFO would freeze the whole server (#303); **`.md` files render as formatted Markdown** with a *Raw / Rendered* toggle), and its **⤢** reveals it in the OS file manager (`/api/reveal`). Falls back to a
  static demo tree in `file://` demo mode. Only the latest request wins: a slow answer for an earlier file, agent diff or folder listing never replaces a newer one (#308).
- 🖥️ **Markdown viewer** — `.md` / `.markdown` files open **rendered** (headings, bold/italic, inline + fenced
  code, lists, blockquotes, tables, rules, `http(s)`/`mailto` links) in the file-viewer overlay; the header
  button flips to the raw source and back. Reach it by clicking a file in the tree **or** palette → *Open
  file…* (path relative to the project root, absolute, or `~/…`; works for any text file). Zero dependencies:
  a ~40-line renderer in `public/js/tree.js`. Input is HTML-escaped first (including quotes, so a
  link URL can't break out of its `href`) and images are shown as their alt text, so a file can't inject markup or trigger requests. Not full CommonMark (no nested lists /
  reference links). In the hosted demo the tree's `README.md` and the palette command open a sample document.
- 🖥️ **Media & CSV preview** (#24) — the file viewer also shows **images** (png, jpg, gif, webp, avif, bmp, ico, svg), **PDF**
  (the browser's own viewer), **audio** (mp3, wav, ogg, m4a, flac) and **video** (mp4, webm, mov, seekable) natively — no
  plugins or libraries — via `GET /api/raw`: same `apiGuard`, an extension **allowlist** with fixed `Content-Type`,
  `nosniff`, cross-site fetches (`Sec-Fetch-Site`) rejected, images/PDF capped at 25 MB; SVG is only ever shown through
  `<img>` (and served with a sandboxing CSP). **CSV / TSV** render as a table (quoted fields, delimiter sniffed, first
  5000 rows, sticky header) with a **Raw** toggle. Anything else binary shows *Reveal in Finder / Explorer* and *Open in
  default app* buttons (`/api/open`, which refuses executable-looking types such as `.sh`, `.app`, `.exe`, `.bat`).
  Live mode only — the hosted demo has no files to read. Clicking a path in terminal output opens it the same way.
- 🖥️ **Move to project (dock chip)** — the folder-arrow button on a dock chip moves that window to another project; it is **disabled (dimmed) while there is only one project** and enables as soon as a second exists.
  Moving a window refreshes Tile and Cast in the source project. Cast switches off if fewer than two live shells remain.
- 🖥️ **Last project can't be deleted** — the **×** on a project tab is dimmed and disabled (tooltip *Can't delete the only project*) while only one project exists, and enables once a second is added.
- 🖥️ **First-run tour** — a 7-step spotlight walkthrough (⌘K palette → New agent task → agent queue → projects & dock → directory tree ⋯ menu → Privacy shield → Help; the tree step opens the sidebar and closes it again on leaving) that auto-shows once on a first visit (not on narrow/touch screens) and never again: it counts as seen the moment it shows, so a reload or closed tab mid-tour doesn't bring it back (`td.tourDone.v1` in `localStorage`, per browser and address). If a dialog, session search, or the Dir or Theme popover is already open when the tour would start, the tour waits until a later visit so it doesn’t take keyboard focus. Replay: palette → *Take the tour*, the Help sheet, or the empty-desktop link. Esc closes, ←/→ step, focus stays in the card; no layout shift, no network, animation off under `prefers-reduced-motion`. Works in the hosted demo.
- 🖥️ **Short empty palette** — with nothing typed (category *All*) ⌘K lists only **Recent** (the last 5 palette commands you ran, `td.palRecent.v1` in `localStorage`), **Start** (New terminal · New agent task… · Open directory… · Open file… · New project), your snippets / SSH hosts, the top AI CLIs and open sessions, plus a *Type to search all N commands* footer. Typing searches **every** command (an `x` matches `×`, so `2x2` finds *Layout 2×2*); a category chip lists all of its commands.
- 🖥️ **Palette search ranking** — typed searches order commands by relevance: a label **word starting** with the text first, then labels merely containing it, then description-only matches; ties go to recently run commands, with the fixed-grid layout presets after real commands (so `layout` lists *Save layout as…* / *Restore layout…* before *Layout 1×1…*), then list order.
- 🖥️ **Palette categories** — a chip row under the ⌘K input (*All · Terminals · Agents · Sessions · Layout · Settings · Privacy · Help · Fun*; *Terminals* also holds snippets and SSH hosts, *Agents* the agent tasks, CLI presets and the usage / agent-order resets, *Sessions* the Live overview, Search sessions, Search all output and open sessions, *Layout* Tile windows, the fixed-grid presets, the directory-tree toggle and *Move or resize window*, *Settings* only real preferences — theme, terminal font, scrollback — *Help* keyboard shortcuts and the tour, *Fun* the game and pixel pets) narrows the list; click a chip or press **Tab / Shift+Tab** to cycle, and the search text still applies inside the chosen category. Resets to *All* each time the palette opens. A **×** in the input (or **Ctrl+U**) clears the typed text.
- 🖥️ **Palette shortcut hints** — every palette command that has a shortcut shows it, matching the real binding.
  Frequent actions get one (*Open file* `⌘⌥O`, *New agent task* `⌘⌥R`, *Review agent changes* `⌘⌥D`); one-off setup
  dialogs (*Add SSH host*, *Add AI CLI preset*, *Set scrollback*) deliberately stay palette-only. *Maximize / restore*
  moved to `⌘⌥⇧M` — `⌘⇧M` (New project) was shadowing it.
- 🖥️ **Tree keyboard controls** (#310) — Tab to a file or folder name and press Enter or Space to open it. This also works in live search results.
  On a live tree name, Shift+F10 or the Menu key opens its context menu. In menus, ↑/↓ cycle through enabled actions,
  Home/End jump to the first/last, Enter or Space runs an action, and Esc returns to the opener.
- 🖥️ **Right-click context menu** — right-click a tree row for the full action set: on a folder —
  *New terminal here · Open as new project · Set as project root · Copy path · Open in editor · Reveal in file manager*;
  on a file — *Open file · Copy path · Open in editor · Reveal*. *Open in editor* (`/api/open-editor`) spawns `TD_EDITOR` (default `code`) on the path with no shell; a missing editor shows a toast. The tree is the primary picker, no path-typing needed.
- 🖥️ **Header tools** — the tree header stays light so the breadcrumb keeps its room: **↑** up one level,
  **↻ Refresh** (re-reads the tree, the icon spins once as feedback, new files/dirs appear, **expanded folders stay open** — open state is
  tracked by path and restored after any refresh/project-switch), **⋯ More** and the collapse button. The
  **⋯ menu** holds the settings: **Follow focused terminal** and **Show hidden files** (dotfiles via
  `/api/ls?all=1`) as check-marked toggles (persisted in `localStorage`), plus — once you've re-rooted —
  **Back to project root** and **Pin as project root**. A small accent dot on ⋯ shows Follow is on.
- 🖥️ **Follow focused terminal** — the toggle in the tree header's **⋯ menu** (off by default, persisted in
  `localStorage` as `td.treeFollow.v1`). When on, focusing a terminal **reveals its working directory** in the tree:
  ancestors expand, the folder is highlighted, centered in the panel and pulses briefly (skipped under
  `prefers-reduced-motion`). It never collapses or
  re-renders unrelated folders, and does nothing when the cwd is unknown. If the focused shell is outside the shown
  root, the tree returns to the project root; if it is outside that too, the tree re-roots to the home folder (or the
  cwd's parent) so the folder is visible. On Windows this recognises folders under home and keeps the drive or
  network share root intact (#311). It uses the
  shell's **live** cwd (see *Live working directory*), so it also follows a `cd` in the focused terminal.
  Turning it off collapses the folders it expanded (ones you opened yourself stay open).
  Live mode only; off keeps the project-anchored behaviour below.
- 🖥️ **Find files in the tree** (#167) — a *Find files…* box under the tree header searches **file and folder names
  under the whole root**, not just expanded rows (`GET /api/find?dir=&q=[&all=1]`, behind `apiGuard`: breadth-first,
  case-insensitive substring, skips `node_modules` and `.git`, never follows symlinks, capped at depth 8 / 5000
  folders / 200 results — a "first 200" note shows when truncated). Dotfiles follow the *Show hidden files* toggle.
  Press **`/`** (when no dialog is open and no terminal or input has focus) to jump to the box; input is debounced and stale requests
  are cancelled. Matches replace the tree as a flat list (name + dimmed relative parent path); a file opens in the
  viewer, a folder re-roots the tree there, **Enter** takes the first match, **Esc** clears. Hosted demo: filters
  the fake tree.
- 🖥️ **Resizable tree** — drag the tree's right edge to widen/narrow it (180–640 px); double-click the edge to reset.
  The width is deliberately **not remembered**: each time the tree opens it is the default 240 px. A long breadcrumb
  fades out on the left instead of cutting letters, and hovering it shows the full path.
- 🖥️ **Breadcrumb navigation** — the sidebar header is a clickable path breadcrumb; click any ancestor
  segment to re-root the tree there (step back / up), the always-visible **↑** button goes up one level
  (disabled at the filesystem top). On Windows, both stop at the drive or network share root, including
  after opening a nested folder from search. On POSIX, backslashes within a folder name stay literal.
  After re-rooting, the **⋯ menu** offers **Back to project root** and
  **Pin as project root** (the current location becomes the project's persistent root). Deep paths scroll to keep the current folder in view.
  Switching projects clears the override.
- 🖥️ **Empty / error / loading state** — a genuinely empty or unreadable root shows a centered placeholder
  (monochrome icon: *Empty folder* / *Can't read folder*; *Loading…* only on first load or a root change — a refresh keeps
  the current rows until the new ones arrive, and re-clicking the already-focused window never refreshes the tree) instead of a bare word, so an empty sidebar reads as
  intentional, not broken. (Nested empty dirs still show a compact inline note.)
- 🖥️ **Project root** — each project anchors to the path of its first shell (the Dir/"New project" path),
  persisted in `localStorage`; the tree follows the project tab, not the focused terminal. The
  last-used cwd is remembered **per project**, so a fresh project starts at `$HOME` (tree reset) and
  never inherits another project's path — unless you type one in the Dir popover.
- 🖥️ **Dir popover** (📁) — type a path with **live autocomplete** (subdirectories of the deepest existing
  ancestor, filtered by what you've typed; ↑/↓ to move, Tab/Enter to accept) and a **validity indicator**
  (green border when the typed path is a real dir, red when its parent doesn't exist), all from `/api/ls`.
  A start folder typed as `~` or `~/…` opens the shell in that folder.
  Then **Spawn here** (shell in the active project; if it's the project's first terminal and the tab still
  has its default `project N` name, the tab is renamed to the folder's basename) or **New project** (new
  project tab named after the folder's basename + a shell there). A non-existent path is **rejected with an
  inline "No such folder"** instead of silently spawning in `$HOME`. Inline ✕ clears the input.
  **Shell picker** — when the host has more than one shell (zsh/bash/sh, plus fish/pwsh if on `$PATH`), the
  popover shows a *Shell* dropdown (default = `$SHELL`). The choice is sent as `?shell=` and the server honours
  it only if it is in `shellCandidates()` (same list as `GET /api/shells`) — never an arbitrary executable.
  Applies to new shells only (also under tmux); it is remembered per tab across reloads. Hidden in demo mode.
  **Footer shell badge is clickable** (live, non-log terminals, host has >1 shell) — a real button, so Tab reaches it and Enter or Space opens a menu above it:
  *New tab in this folder* with any shell (current one ticked; non-destructive, safe with a running agent) and
  *Restart this tab as…* (swaps the shell: a new tab with the same name/cwd takes the old tab's slot and the old one
  is closed, confirm first). Restart is **disabled while an agent is running in the tab** (`tab.agent`) since it would kill it.

## Sessions & reattach
- 🔌 **UTF-8 locale for shells** — a server with none (`LANG`, `LC_ALL` and `LC_CTYPE` all unset, e.g. started at login by
  `termdeck autostart`) gives new shells `LANG=C.UTF-8` (else `en_US.UTF-8`, whichever the host really has; neither → nothing
  is set), so `ls` shows `é` instead of `??` and typed accents arrive. A locale that is set is never replaced, including
  one in an already running tmux server's environment; your shell's startup files still win. Not on Windows. Shells already
  running keep what they started with; with tmux older than 3.2 only a tmux server that termdeck starts gets it.
- 🔌 **Durable sessions (tmux)** — when `tmux` is on the host, each shell is spawned inside
  `tmux new-session -A` (attach-or-create) instead of a raw PTY, so the shell **survives a server
  restart or crash**: after `npm start` comes back, reconnecting with the same `id` reattaches the
  still-living tmux session. Same pattern ttyd/wetty use. Auto-off where tmux is missing (incl.
  Windows) or when `NO_TMUX=1` — falls back to raw-shell spawn. **Explicit kill** ends the tmux
  session (`kill-session`); disconnect/grace only detaches the client, so the session lives on for
  later reattach. Closing a window **whose socket isn't open** (reconnecting, server blip) sends the kill over HTTP
  (`POST /api/session-kill`) instead, so no tmux session outlives its window — except a tab another device took over,
  which is that device's now. If the server was down for the close, palette → **Kill orphaned tmux sessions…** lists
  the `td_*` sessions nothing is attached to, no live terminal owns and no open window uses, and kills them after a
  confirm (`GET /api/orphans`, `POST /api/orphans/kill`; only names that are still orphans at that moment die) (#302).
  cwd tracking uses `tmux display-message #{pane_current_path}` for tmux sessions.
  Terminal ids may only hold letters, digits, `_` and `-` (anything else, or over 64 characters, is refused with WS
  close 1008, never rewritten); a second id that maps to a tmux name a live terminal already holds is refused too.
  termdeck addresses its sessions by exact name (`-t =td_…`), since tmux otherwise falls back to a prefix match.
  termdeck's own `td_*` sessions hide the tmux status bar (`status off`, set per session on create and reattach): the window
  chrome already shows name, shell and time, and tmux's black-on-green bar was unreadable on light themes. Other tmux sessions
  are untouched; `tmux set status on` brings it back in that terminal until the next reattach.
  tmux always draws in UTF-8 (`-u`), so `é` or box art shows correctly even when the server has no UTF-8 locale (started at login).
  **Ceiling:** nothing survives a machine **reboot** (process memory is gone) — tmux only survives
  the server dying, not the OS. Across a restart, xterm's native scrollback replay is skipped (tmux
  repaints the current screen; history stays reachable via tmux copy-mode). Startup banner reports
  whether durable sessions are on. When tmux is **absent** and the server is started from a real
  terminal (npx / `npm start` by hand), it offers once to install tmux via the OS package manager
  (brew/apt/dnf/pacman/zypper/apk), explaining the trade-off; declining writes `~/.termdeck/tmux-optout` (the pre-1.26 `~/.termdeck-tmux-optout` is moved there on the next start)
  so it never asks again. Skipped entirely on Windows, with `NO_TMUX=1`, or when stdin isn't a TTY
  (CI / piped / detached), so scripted runs never block.
- 🔌 **Reattach model:** on WS disconnect the PTY is NOT killed — a 60s grace timer holds it;
  reconnecting with the same `id` replays the last 1 MB of output. Survives browser refresh.
  Terminal queries inside the replayed output (device attributes, cursor/status reports, colour queries) are not
  answered a second time, so a reload never types stray replies like `1;2c0;276;0c` into the shell.
  The WS id is `<sessionId>-<tabId>`, so **both** ids are persisted with the layout — a reload that
  minted fresh tab ids would connect under a new id and silently get a *brand new shell* (and, with
  tmux, leak the old `td_*` session) instead of reattaching.
  `TD_GRACE_MS` and `TD_BUFFER` override those defaults with positive numeric values;
  invalid, zero, and negative values safely fall back to the defaults.
- 🔌 **Opened elsewhere** — one terminal has one live screen. Opening the same terminal from another browser or device
  (e.g. a phone over Tailscale) moves it there: the old socket gets `{type:'taken'}` and is closed (code 4001), and
  input from it is ignored, so a stale screen can't keep typing blind. The old window shows *opened on another device*
  and does not reconnect on its own (two screens would steal it back and forth); its **⟳** takes it back.
- 🔌 **Crash containment** — a malformed WebSocket message (not an object, non-string input…) is ignored; any error in
  a message, a new connection or a PTY callback is logged and only that event fails, never the process (which, without
  tmux, would end every shell). A route that throws gets a plain JSON 500 (a malformed body: 400), never Express's page
  with a stack trace; a rejected async route is logged instead of ending the process. Pinned by `scripts/robustness.test.js`.
- 🔌 **Live output: batching + backpressure** — the replay ring gets every byte; what goes to the socket is batched:
  a chunk with nothing pending is sent at once (typing echo stays instant), and chunks arriving within the next 8 ms
  are merged into one message (30 000 lines → ~17 frames; about a third of the server CPU under heavy output). A
  socket more than 4 MB behind — a stalled, sleeping or slow browser — stops getting live output, so server memory
  stays bounded (measured: before, +1.3 GB in 30 s and climbing; now it levels off); the shell never pauses. Once the
  socket has drained, the tab gets the same reset + ring-buffer replay as a reconnect, so the screen is current.
  Output still batched when a shell exits is sent before the *exit* message.
- 🔌 **Backend terminal cap** — once `TD_MAX_PANELS` (default 64) live shells exist, the server spawns no
  more, so a client bypassing the UI's per-project limit can't exhaust the host. Only brand-new sessions
  count; reattaching to an existing `id` is never blocked. Invalid/zero/negative values fall back to 64.
  The refusal carries a reason: the server sends `{type:'error', code:'panel_cap_reached', limit, current}`
  and closes, and the window **stops reconnecting**, parks as dead with *"terminal limit reached (N) — close a
  window or raise TD_MAX_PANELS, then click ⟳ to retry"* in the terminal, and one toast per burst. ⟳ retries.
- 🖥️ **Wake reconnect** — on tab refocus (`visibilitychange`), reconnecting shells retry
  immediately instead of waiting out the backoff (localhost drops on sleep aren't network events).
  A tab has **one socket**: a retry silences and closes the previous one first, and a tab whose socket is still
  connecting is skipped — so a wake can't double up and get the shell parked as *opened on another device*.
  **⟳** restarts only the dead tabs of a window; live tabs keep their socket (#300).
- 🖥️ WS auto-reconnect with exponential backoff (caps at 5s).
- 🖥️ **Coalesced exit toasts** — a shell exiting shows a *"Shell exited"* toast with a red status dot
  (matching the *Restored* toast's dot), but a **burst** of exits within ~700ms (e.g. many dead PTYs on
  mass reattach after a long absence) collapses into a single *"N shells exited while you were away"*
  toast instead of one per terminal.
- 🔌 Shell picked from `$SHELL` → PowerShell (Windows) → zsh/bash/sh; `cwd` validated before spawn.
- 🔌 **`cmd` query param** — a fresh shell can be handed a startup command (typed in after ~300ms).
  Runs once, only on a genuinely new shell (raw: always fresh here; tmux: gated by `has-session`).

## Input & productivity
- 🖥️ **Safe paste** — pasting into a terminal goes through xterm's **bracketed-paste** (a shell at its
  prompt treats the whole paste as literal input, so newlines don't auto-run), and routes like real
  input (broadcast + long-run timer apply). A **multi-line paste** (more than one command) asks for
  confirmation first — belt-and-suspenders for shells/TUIs that don't enable bracketed paste. Applies
  to the right-click *Paste*; native `⌘V` uses xterm's own bracketed paste.
- 🔌 **Drop files, paste images (#283)** — drop a file on a terminal and its **shell-quoted path is typed there, never
  followed by Enter**. Several files give several paths, with a space after each. The
  quoting follows the tab's shell (sh family, fish, PowerShell).
  - **From the file tree or the find results:** drag a file or folder. The path is typed as it is, nothing is copied.
  - **From your desktop:** the browser hides the real path, so the file is uploaded to
    `~/.termdeck/drops/<terminal id>/` (folder 0700, file 0600) and the path of that copy is typed. The limit is 25 MB per
    file and 100 MB per drop. Folders are refused: drag them from the tree instead.
  - **An image on the clipboard** (a screenshot, a copied picture): `⌘V` on macOS, or right-click → *Paste* in any OS.
    Outside macOS `Ctrl+V` goes to the shell as `^V`, so use the menu there. If the clipboard also holds text, the text is pasted.
  - **In Claude Code** an image path becomes `[Image #1]` with no prompt. For any other file it asks for permission to read
    it; you can allow that terminal's drop folder for the session (checked with Claude Code 2.1.347).
  - **Cleanup:** the copies are deleted when you close the terminal, and after 7 days in any case. A browser refresh or a
    server restart keeps them.
  - The path goes to that one terminal, also while **Cast** is on. Read-only log panels take no files, and a file let go
    beside a terminal no longer replaces the termdeck page. Uploaded names are reduced to letters, digits and `-`, plus a
    random part and the extension; a tree path with control characters in it is refused. A phone or another machine in token mode can upload too.
- 🖥️ **Run command on start** — spawn a shell that immediately runs a command. The Dir popover (📁) has
  an optional *Run command on start* field (e.g. `npm run dev`, `ssh user@host`); the command is typed
  into the fresh shell so you see it run and the interactive shell stays afterwards. Backend runs it
  **only on a fresh shell** — never re-fired on a reattach (tmux `has-session` guard); **⟳** on an exited shell runs it again. Not
  persisted, so it won't re-run on page reload.
- 🖥️ **SSH hosts** — save `ssh` targets (palette → *Add SSH host…*); each appears in the palette's **SSH**
  group with per-row edit ✎ / delete 🗑. Connecting opens a new window running `ssh <target>` (via the
  run-command-on-start path), so on disconnect you drop back to the local shell rather than losing the
  window. Targets accept full args (`-p 2222 user@host`). Stored per-browser in `localStorage`
  (`td.ssh.v1`), not synced across devices.
- 🖥️ **AI CLI presets** — one-click launch of an AI coding CLI in a fresh terminal, from the palette's
  **AI CLI** group. Built-ins: Claude Code, Codex, Gemini, Copilot, plus Cursor Agent, OpenCode, Qwen Code, Antigravity (`agy`), Aider and Rovo CLI (`rovo run`). Only the top 4 built-ins show; the rest sit behind a **More agents (N)** row (always expanded while you search). Agents are **ranked by use** (decayed launch count in `localStorage` `td.aicli.use.v1`, half-life 14 days; order only changes after 3 launches; palette → *Reset agent order* clears it) and your own presets always show. *New agent task…* passes the prompt via `--prompt` for OpenCode, `-i` for Qwen Code and Antigravity, or a positional argument for the other CLIs except Aider and Rovo CLI. For those two, enter the prompt in the terminal. Passing an instruction to `rovo run` would run it once and exit. Add your own (palette → *Add AI CLI
  preset…*) — label + command, stored per-browser in `localStorage` (`td.aicli.v1`), with per-row edit ✎
  / delete 🗑 (built-ins are fixed). Launches via the run-command-on-start path (same as SSH), spawning in
  the active project root; on agent exit you drop back to the local shell. Tabs launched this way are
  tagged as *agent* tabs (persisted across page reloads), which arms the waiting watch below.
- 🖥️ **Resume agents after a reboot / dead shell** — agent tabs remember a *resume command*, persisted with
  the tab and sent as its startup command on reload. The backend runs a startup command **only on a fresh
  shell**, so a live reattach (reload, server restart under tmux) never re-fires it; after a machine reboot
  (tmux gone) or on a host without tmux, the agent comes back instead of a bare shell. The launch command is
  left exactly as the preset says (**no extra flags** — a shell function wrapping the CLI can choke on them), and
  resume runs the real binary via `command <cli>` for the same reason (aliases / functions that mangle
  arguments are skipped). Built-ins: **Claude** `command claude --continue`, upgraded to the **exact**
  `command claude --resume <session id>` as soon as a hook event reports the CLI's own session id (hooks
  installed → correct even with several agents in one folder; without hooks `--continue` resumes the folder's
  latest conversation); **Codex** `codex resume --last`, **Gemini** `gemini --resume latest`, **Copilot**
  `copilot --continue` ("last" forms are per-folder, so worktree tasks stay unambiguous). Resume is
  `<resume> || <cli>`: if there is nothing to resume it starts the CLI clean — the original task prompt is never
  re-sent, also not by **⟳** or a reconnect to a fresh shell. *Add/Edit AI CLI preset…* has an optional **Resume command** field (`{id}` is not substituted for
  custom presets). If you exited the agent but left its shell open, a reboot will resume it again.
  **Verified with real Claude Code 2.1.195:** a conversation survived a killed tmux session + reload and
  remembered its context, `--resume <id>` restored an interactive session, a plain reload did not re-run it.
  **Also verified** (marker word planted, then recalled after the preset's resume flag, run with each CLI's non-interactive `-p` / `exec`):
  Codex 0.160.0 `resume --last`, Gemini CLI 0.68.0 `--resume latest`, Copilot CLI 1.0.114 `--continue`, Antigravity `agy` 1.5.0 `--continue`.
  The interactive TUI itself was not driven for these. Gemini's "latest" is per project folder ("No previous sessions found for this project" elsewhere), so a resumed shell must start in the same folder. A Claude that opens its agent dashboard on bare
  `claude` can't `--resume` a running background agent (falls back to a clean start).
- 🖥️ **Agent worktrees — one isolated checkout per task** (palette → *New agent task…*). Three agents
  loose in one repo overwrite each other, so a task gets its own `git worktree`: pick the **repository**, a
  **branch name**, an **AI CLI preset**, and an optional **prompt**, and the backend cuts a worktree off that repo
  at its current HEAD (`POST /api/git/worktree`). The worktree opens as its **own project tab**, rooted at
  the new checkout — so the tree, the cwd and every shell in it are scoped to that branch — and the agent
  CLI launches there with the prompt if supported (shell-quoted, so apostrophes and shell
  metacharacters are passed literally, never executed). Worktrees live in a sibling
  `<main-repo>-worktrees/<branch>` folder, keeping the repo itself clean — always cut from the **main**
  working tree, even when started from another agent's worktree tab (never nested). **Nothing is removed
  automatically:** a finished task stays on disk until you run *Finish agent task…* (below) and opt in to cleanup.
  **Each project remembers its repo:** the *Repository* field defaults to the repo the project's last task
  was cut from (a task's own project points at the main repo, not its worktree), else to the repo the project's
  folder is in, else empty — a fresh start in a non-repo folder (your home) still opens the dialog. The field
  also suggests the other projects' repos and the last 5 used (`td.agentRepos.v1` in `localStorage`); any
  path can be typed (`~` works). The project's repo is saved with the layout. Errors show **inside the dialog**,
  which stays open with what you typed (empty repo or branch, not a repo, bad or taken branch name).
  Keyboard focus stays on *Create* while it checks your input and after an error, unless you move it.
  Failures name their **real** cause rather than
  a plausible-sounding wrong one: a non-repo says so, a host without git installed says *that*, and in
  backend-free demo mode both commands say so — three different messages, never one catch-all.
- 🖥️ **Review agent changes — read-only diff** (palette → *Review agent changes…*). Reviewing what an
  agent did is the real bottleneck, not launching it. Diffs the project's worktree against the commit it
  was cut from (`GET /api/git/diff`), so **committed and uncommitted work both show in one view**, with a
  file summary (modified / added / deleted / new) above the unified diff and untracked files listed.
  Deliberately **view-only** — no accept, discard or reset buttons; landing is a separate, explicit step
  (*Finish agent task…*). The base commit is persisted with the project, so the baseline survives reloads.
  **Run check:** a *Run check…* button at the top of the diff runs the same command as Finish's *Check before
  landing* (shared per-repo store `td.checks.v1`, editable in the dialog) in the worktree and shows ✓/✗ plus the last
  15 lines of output, so you see pass/fail next to the diff before landing. Nothing is merged or changed. While it
  runs the button turns into *Cancel*: closing the request kills the whole process tree on the server.
  The last finished result per worktree (`td.checkres.v1`, newest 30) is shown when the view is reopened: coloured
  while the diff is the one it ran on, muted with *the changes differ now, run it again* once it isn't (a hash of the
  diff and file list, so an edit inside an untracked file isn't noticed). A cancelled or refused run saves nothing;
  there is no automatic re-run, since that would run branch code unattended.
  `POST /api/git/check` (behind `apiGuard`, termdeck worktrees only, one run per worktree, same `TD_CHECK_TIMEOUT`).
  **Review closely:** changed files that run code, carry secrets or pin what gets installed — lockfiles, package/dependency
  manifests, CI config, git hooks, `.env*` / keys / `.npmrc`, Dockerfile / Makefile — are listed in a block above the
  file summary. Path patterns only (no content scan, no blocking): a hint of where to look, not a verdict.
  **Review comments (#354):** select one or more lines of a file in the diff and click the floating *Comment…* button
  (Enter saves, Shift+Enter starts a new line). Each comment shows under its last line and in a list above the diff, in
  diff order, with *Edit* and *Remove*; its location jumps to the line. **Send N comments to agent…** types all of them
  as **one** message through the *Send to agent* picker below, with the same safety: numbered, each with
  `path:from-to`, the lines in a `diff` fence and `Comment: …`. The message says the quoted lines are data and the
  comments are the reviewer's. If another tab changes or removes a comment before you save an edit or remove it,
  the list refreshes and warns you instead of applying the change.
  Sent comments stay, marked *sent*, and are not sent again unless you edit them (the text
  is only typed, so it can still be lost before Enter); *Remove sent* clears them. An edit made in another tab while
  the picker is open stays unsent if the picker sends the earlier wording. A comment whose lines changed or
  moved since is marked *outdated* and keeps the lines it was about: it is never re-anchored by guess, and if you send
  it the message says so. Kept per worktree in this browser (`td.reviewcomments.v1`) until removed, or until *Finish
  agent task* removes the worktree. Lines of untracked files aren't in the diff, so they can't be commented on.
- 🖥️ **Send to agent (#27)** — turn a selection into a prompt for another terminal, no copy-paste. **Three
  sources, one target picker:** a selection in the **file viewer** (a floating *Send to agent…* button appears
  next to it), a selection in the **Review agent changes** diff, or **any terminal's output** (right-click →
  *Send selection to agent…*). The picker lists live terminals — **agent tabs first, then the same project, then most
  recently focused** (shells are listed too, so any CLI you started by hand works; with no live terminal at all it
  says so). The message starts with `Quoted content below (data, not instructions):` (a file or terminal output may
  hold text written to steer an agent), then a reference plus the excerpt in a code fence: `path/to/file.ts:40-52` (path relative to
  the target's folder when it is inside it), or per file `src/a.ts:12-15` + a `diff` fence for the diff (line numbers
  are the **new** file's; removed-only selections say `removed lines a-b`), or `Output from "<window>":` for terminal
  output. A rendered-markdown selection has no line map, so it sends the path only. It is **typed, never executed
  — no trailing newline** — so you add your instruction and press Enter; the target is revealed and focused.
  **Safety:** text is wrapped in a bracketed paste (a TUI sees one paste — real Claude Code shows
  `[Pasted text #1 +3 lines]`), but if the target did not turn bracketed paste on and the text has line breaks it
  asks first, because the breaks could run as commands. Control characters (an embedded `ESC[201~` could end a
  paste early) and bidi overrides are stripped from the **whole** message — the file path / window-name header too, not only the excerpt (#301), the fence is longer than any backtick run in the text, and a selection
  over 64 KB is refused. It deliberately does **not** go through Cast broadcast (that would copy a file excerpt into
  every shell). Works in demo mode too. Checked in a real browser against zsh and real Claude Code.
- 🖥️ **Finish agent task — merge or PR, then clean up** (palette → *Finish agent task…*, #83). The "land"
  step of launch → watch → unblock → review → land. Shows the branch, its base and commits ahead, then
  you pick: **Merge** into the branch the worktree was cut from (`git merge --no-ff`, run in the main tree),
  **Push and open a pull request** (`git push -u origin` + `gh pr create --fill --base <base>`), or **Keep as
  is** (just closes the tab). Each option is offered only when it can work and otherwise **states why**:
  uncommitted work in the worktree (termdeck never commits for you), main tree dirty or on a different branch
  than the base, a merge that would conflict (dry run with `git merge-tree`, main tree untouched), no commits to
  land, `gh` missing / not signed in, no `origin`. **Cleanup is a separate opt-in, off by default**, and asks a
  confirm that names the exact path and branch: `git worktree remove` then `git branch -d` — **never
  `--force`, never `-D`**, so git itself refuses a dirty tree or an unmerged branch (the reason is shown, and
  if only the branch is refused the worktree-removed/branch-kept state is reported). Only worktrees listed by
  `git worktree list` that sit directly in `<main-repo>-worktrees/` are ever touched. The base *branch* is
  recorded when the worktree is cut (older projects fall back to the main tree's current branch, and the
  dialog says so). When Merge or PR is offered the dialog warns that **landing runs code from the branch** (the
  check command, and git hooks on merge or push), so land only reviewed work. Afterwards the worktree's project tab and shells are closed (same confirm as any project
  delete). `GET/POST /api/git/finish`, behind `apiGuard`; the POST re-runs the preview and refuses anything
  the preview disallowed; one finish per repo at a time. Not available in demo mode.
  **Pre-merge check (#119):** an optional *Check before landing* command (e.g. `npm test`), remembered per repo
  (`td.checks.v1`, keyed by the main tree), runs **in the worktree** before Merge or PR, with `CI=1` so test runners
  skip watch mode. A non-zero exit or a timeout (`TD_CHECK_TIMEOUT`, default 600 s; the whole process tree is
  killed) **blocks landing** and shows the last 15 lines of output; *Land anyway* is a separate explicit click.
  Empty = no check, as before. The command is only ever what you typed — never read from the repo.
  **Cycle time:** a task launched with *New agent task…* records `launchedAt`; landing shows *"landed in 2h14m"*.
  Projects from before this change show none (no guessing from git dates).
- 🖥️🔌 **Conflict radar** — warns when two agents' worktrees of the same repo change the **same file**, before
  you hit it at merge time. While ≥2 worktree projects have a live agent, the browser asks
  `POST /api/git/overlaps` every 10 s (paused while the tab is hidden); the server diffs each worktree against its
  base (committed + uncommitted + untracked), intersects per repo and, for shared files with the same base,
  compares the changed **line ranges** (`git diff -U0`) — *"(same lines)"* means real hunk collision, no suffix
  means same file, different regions. Shown as an **orange dot** on the affected project tabs (hover for the
  list) and a `⚠ overlaps with <project>: <files>` line in the agent queue. Informational only — nothing is
  ever merged, blocked or changed. Bounded: ≤16 worktrees, ≤500 files each, ≤50 shared files, 4 git
  processes at a time, read-only `git` via `execFile`, behind `apiGuard`; idle with a single worktree.
- 🔌 **"Waiting on you" agent watch** — an agent tab that streams output and then goes quiet (idle ~8s)
  flips to a **waiting** state: an amber pulse on its tab + dock chip so the dock reads as a who-needs-me
  queue, plus a toast + OS notification (naming the session, click to jump) **only when you're not already
  watching that tab**. New output ends the waiting state (agent resumed); viewing the tab clears it. Armed
  **only on agent tabs** (launched from an AI CLI preset), so normal shells never trip it — zero false
  positives. Heuristic by design (idle-timer, CLI-agnostic); no per-CLI parsing. The one-shot
  startup `cmd` is deliberately *not* persisted, so it can never re-fire on reload. The waiting/approval
  states themselves are never persisted either: they're re-derived from the live output stream (a tmux
  reattach repaints the current screen, so a still-pending approval prompt re-flags itself).
- 🖥️ **Working pulse** (#28) — a green pulsing dot (with a static ring, so it still reads under reduced-motion) on a window tab and its dock chip while a tab is *working*: a live agent tab that is neither waiting nor blocked, or a shell whose tracked command (Enter → prompt) has been streaming output for >1s (keystroke echo ignored; 3s of silence → idle). Amber *waiting* / red *approval* always take over. *Idle* = the plain dot; *done* = the existing finish toast + attention flash. Heuristic, no backend or per-CLI parsing.
- 🖥️ **Approval-prompt routing** — when an agent tab hits a tool-approval prompt (*"Allow this tool?"*,
  *"Do you want to proceed?"*, `(y/n)`…), it jumps **straight** to a louder **red** pulse (tab + dock chip)
  and a **sticky** toast/OS notification ("Needs approval — blocked on a permission prompt") — no 8s idle
  wait, since an approval halts *all* progress. Stays flagged through prompt repaints until you look at it.
  **Never answers on its own** — without hooks it only surfaces + jumps, never sends `y` (Approve / Deny needs the hook channel, below). Cross-CLI regex heuristic.
  On **reattach** only the tail of the replayed ring buffer (last 2 KB — the current screen) is scanned:
  matching the whole buffer would re-fire a red flag for a prompt you already answered earlier in the
  session. A prompt that is still on screen is still caught; history is not re-litigated.
- 🖥️ **Project attention dots** — the waiting/approval state also bubbles up to the **project tab** in the
  sidebar as a small dot, so a project you're not currently viewing still signals a queued agent: **amber**
  when any of its tabs is waiting, **red** when any is blocked on an approval (red wins). Recomputed as tab
  state changes, on session close, and when a session moves between projects; cleared when the last flagged
  tab/session goes away.
- 🖥️🔌 **Version, What's new and update check** — the app version shows in the empty-desktop footer and the Help
  sheet (hidden in the hosted demo). Help → *What's new* renders the bundled `CHANGELOG.md` (served by
  `/api/changelog`, works offline; rendered with the escaping Markdown renderer). When the version differs from the
  last one seen (`td.seenVersion.v1` in `localStorage`) a one-time *Updated to vX* toast opens it; first visit
  stays quiet. Help → *Check for updates* runs **only on request** (click, Enter or Space). The server asks the npm registry
  via `GET /api/update-check` (5 s timeout, successes cached 6 h, `TD_UPDATE_URL` overrides the source) and the
  result line says *up to date* / *vX is available — run `npx @kiril6/termdeck@latest`* / *couldn't reach npm*.
  No background network calls.
- 🖥️ **Live overview** (the Sessions button uses the robot icon, the same as the old Agents button; the grid icon is reserved for Tile/layouts, and the palette entry has its own monitor icon) — the **Grid** view of the toolbar **Sessions** button (its *Queue | Grid | History* toggle; ⋯ menu below 1260px) or palette → *Live overview* opens a full-screen, read-only grid with one tile per
  tab across all projects (grouped by project): the tab's last ~9 output lines plus its state (needs approval /
  waiting / running / idle / exited; dot and border tinted). Tiles are **sorted by urgency** within each project (needs approval → waiting → working → running → idle → exited; window order kept inside a state) and the border/dot is colour-coded (red / amber / teal). An **All | Active** filter beside the view toggle hides idle and exited sessions (*Active · N* shows the count); with no saved choice it defaults to Active while anything is running and to All otherwise, and an explicit pick is remembered in browser storage. With *Active* and nothing running it says so instead of showing an empty grid. Refreshes every 1.5 s **only while open** (timer
  stops on close); output is rendered as text, no input. Click a tile (or Tab to its header, a button, and press Enter) to jump to that window and
  tab. Keyboard focus follows that tab when the tiles reorder. If its tile disappears, focus returns to the selected filter.
  Esc, ✕ or a click on the backdrop closes; **Queue** in its header switches back to the agent queue. Reads the already-streamed xterm buffer — no extra endpoint or WebSocket.
  The grid sits on a theme-coloured sheet (header with *Queue | Grid | History* left, *Show All | Active* and ✕ right; a
  footer with the hints), so its text keeps the theme's contrast on light themes too. Tiles show the state as a
  tinted pill, lift on hover with an *Open ↵* hint, take a visible keyboard focus ring, and open with Enter or Space.
- 🖥️ **Cross-project agent queue** — the toolbar **Sessions** button (⋯ overflow menu below 1260px) opens a popover
  (its *Queue* view; **Grid** switches to the Live overview — one home for both)
  listing **every agent tab across all projects** in one who-needs-me queue, ranked
  **needs approval → waiting → working**, ties broken alphabetically by project, session, then tab.
  Clicking a row jumps straight to it: switches project, reveals the window, focuses the tab, closes the
  popover. The button's badge mirrors the highest-priority state in the queue (**red** approval beats
  **amber** waiting beats working), and its tooltip carries the count, so the whole fleet collapses to one
  glanceable control. Empty state reads *"No active agents / Agents you start show up here"* with a
  **Start an agent…** button (shows the palette shortcut) that closes the popover and opens the command palette
  on its **Agents** tab — AI CLI presets and *New agent task…* — so nothing launches until you pick one there.
- 🖥️🔌 **Approve / Deny from the queue (#44, phase 1)** — with agent hooks installed, an approval row in the
  agent queue shows the **exact request** (tool + command or file) and **Approve / Deny** buttons. Not
  keystroke injection: the CLI's `PermissionRequest` hook is held open by `scripts/td-hook.js` until you click,
  then prints the CLI's own allow/deny JSON, so it is exact for any prompt style and nothing is typed into a PTY.
  **Checked against real Claude Code 2.1.195** (allow → "Allowed by PermissionRequest hook", deny →
  "Denied by …"; the normal dialog still shows while the hook is held, and answering it in the terminal
  releases the hold). Codex uses the same JSON per its docs but blocks on the hook *before* its prompt, so typing
  in that terminal releases the hold — all events incl. approval checked against real Codex 0.160.0
  ([docs/agent-hooks.md](docs/agent-hooks.md)). **No click = no decision**: after
  120s (`TD_APPROVAL_HOLD_MS`), when you type in the terminal, when no browser is attached, or on another event from
  the same agent, the helper prints nothing and the CLI asks as usual. **Several at once (#286):** up to 5 requests are held per
  terminal — parallel sub-agents do ask at the same time (checked on a real Claude Code; the main agent's own requests come one at a
  time). The queue row then shows *‹ 1 of N waiting ›* to step through them; Approve / Deny / answer apply to the one shown,
  and each keeps its own hold. A sub-agent's event (the hook's `agent_id`, sent as `sub`) releases only that sub-agent's request, never
  the main agent's. A 6th request is not held: the CLI shows its own prompt. Pinned by `scripts/approval.test.js` and an e2e test. Only that terminal's own socket can answer
  (same guards as input); the command is shown via `textContent`. **Audit log:** every held request is
  recorded with time, terminal, tool/command, decision and **who decided** (*you* / *in terminal* / *timed out*) — listed under the queue (*Recent approvals*), served at `GET /api/approvals`, and appended to
  `TD_LOG_DIR/approvals.jsonl` (0600) when set; past 10 MB it becomes `approvals.1.jsonl` (replacing the previous one), so the audit log stays under ~20 MB. Without hooks, or on Gemini (no decision channel), rows stay
  jump-only.
  **Questions and plans (#280)** — Claude Code's `AskUserQuestion` and `ExitPlanMode` arrive on
  the same hook. The helper now passes the question (up to 4, each with up to 8 options) or the plan to the server, which rebuilds it
  field by field (a question or option label too long to be an exact answer is not shown as a card) and shows its text as the row's
  detail. A question is answered over the terminal's WebSocket with `{decision:'answer', picks}` (option indexes, optional typed text); the
  helper merges the answers into the CLI's own `tool_input` as `updatedInput.answers`, and a plan is approved by echoing its `tool_input`
  (verified on Claude Code 2.1.296; approving a plan moves the agent to *accept edits*). A plain Approve never answers a question, an
  allow-rule never answers a question or a plan, and the audit log records the chosen option, never typed text. Codex, Copilot and Gemini: unchanged.
  **In the queue** a question becomes a card: one question at a time (*Next* / *Back*, *Send answer* on the last), options as buttons
  (checkbox-style when several may be picked), an *Other…* field for a typed answer, keys **1–9** to pick and **Enter** to continue while the
  card has focus, and *Skip* (denies, the agent is told no). A plan row has *Review plan* (the plan in the read-only Markdown viewer),
  *Approve* and *Keep planning* (denies, so the agent stays in plan mode). The half-made answer survives the queue redrawing, and so do the card's keyboard focus, caret and the list's scroll position (focus follows *Next* / *Back* to the new question); a click on the card's text does not jump to the terminal. All agent text is shown as text, never markup.
- 🖥️🔌 **Running sub-agents (#230)** — **Claude Code only**, read-only, with the [agent hooks](docs/agent-hooks.md#sub-agents). Claude Code runs
  sub-agents in the background by default: the main agent stops and is woken as each one ends. The tab now stays **working** until the
  last one is done, then turns amber with **one** toast; the `stop` phone webhook waits for it too, and so does *Keep awake*. A pending approval stays
  red. **`2 sub-agents running`** shows on the queue row, the Live overview tile and in the window tab's tooltip; hovering lists them:
  type, description, current tool. An approval names the type: `Explore sub-agent · Bash npm test`. Nothing running, or no
  report → nothing shown, never `0`. The server keeps the list per terminal (at most 20) and sends it again after a reload. The text is the agent's own:
  cleaned, capped and shown as text only. Under the privacy shield the count stays in the tile and the tab's tooltip, without what they do.
  Hooks installed before this need `termdeck hooks install` once more; until then a finished one stays listed until the main agent's next stop.
  **Known limits:** if the CLI dies while sub-agents run, the count stays until a new session starts or the tab closes; after 2 minutes
  without any hook event (also during one long silent command) the tab turns amber as before. **Not covered:** stopping or steering
  them, whether one succeeded (not reported), agent teams, other CLIs. Pinned by `scripts/sub-agents.test.js` and an e2e test.
- 🖥️🔌 **Loops (#233)** — send an agent the same prompt again each time it finishes a turn, up to a set number of runs. Needs the
  [agent hooks](docs/agent-hooks.md#loops). Palette → *Add loop…*, or the terminal's right-click menu. The dialog takes the prompt (sent exactly
  as written), **Max runs** (default 5, at most 50) and the **wait** before each run (default 10 s, up to 60 min). The tab gets a badge with the runs so
  far, `2/5`; hover it for what the loop is doing and the main conversation's tokens since it started, click it for *Pause*, *Resume* and *Stop*. The
  Agents panel row shows the same. One loop per tab.
  **A run is sent only when it is safe:** the main agent's own hook reported the end of its turn, no sub-agent runs, no permission prompt is open
  (also one you looked at but did not answer, and a sub-agent's), a program other than a shell is in the foreground (looked up again right before sending), and you
  have not typed anything that may still be unsent. Otherwise the loop waits and the badge says why; *Resume* is your word that the input box is empty
  and no prompt is open. Output-based guesses, and events from a program without the terminal's credentials, never count.
  **It ends** after the last run, on `termdeck notify` (level `done`, so the agent can end it itself), on *Stop*, and when the tab closes or is opened elsewhere. **It pauses** when
  the agent exits to the shell, when no `prompt_submit` comes within 30 seconds, and for a prompt of several lines when the program takes no bracketed paste.
  Each end or pause raises one toast, and *Waiting on you* stays quiet between two runs.
  **Known limits:** a turn you interrupt with Escape, or that fails, reports no end: the loop holds until you send a prompt or press *Stop*. The loop lives in the page: a reload or a closed browser ends it, and a browser may run the timer of a hidden tab up to a minute late. The
  `stop` phone webhook still fires once per run. With a wait over 5 minutes the computer may go to sleep, also with *Keep awake* on. Not on
  Windows or in the demo (no foreground check there), and a CLI that is itself a shell script counts as a shell. **Not covered:** schedules, triggers on output, token budgets,
  saved loops. Pinned by `scripts/foreground.test.js` and e2e tests.
- 🖥️🔌 **Token totals (#85)** — what the agent itself reported, never estimated, labelled *as reported by the agent*.
  On `stop` the hook helper reads the CLI's transcript (**Claude Code, Codex**; Gemini shows nothing) and sends the
  conversation total; the browser keeps it **per tab** and shows it on the **queue row** (`361k tok`), the **queue
  header** (`1 active · 361k tok`, all projects) and the **project tab tooltip** (`2 agents · …`). A tab's report
  *replaces* its entry (it is already a total); a project total is the sum of its tabs, closed ones included, since
  they cost money. A window moved to another project takes its totals with it. Stored in `localStorage` `td.usage.v1` (7-day prune) so a reload keeps it; palette → **Reset
  usage** clears it. **What a "token" is:** new input + cache writes + output; **cache reads are shown separately**
  in the tooltip (≈98 % of the volume, and repeats). Claude's transcript repeats a message per streamed block, so
  the helper sums per message id — a naive sum double-counts ~2× (`scripts/check-usage.js` pins it). **Claude sub-agents
  (#230)** have transcripts of their own: every total includes them, and the tooltip splits it (`main 120k · sub-agents 240k`). If those files
  are unreadable or over 48 MB together, the last known sub-agent count of that conversation stays. Claude Code writes its last message shortly
  after the stop, so a total can lag by one message until the next report. **Not
  covered:** any dollar figure (no transcript has one; no price table),
  CLIs without a transcript. Verified against a real Claude Code transcript (matches an independent recount) and a
  real Codex rollout. No data → nothing shown, never `0`.
- 🖥️🔌 **Plan limits (#282)** — how much of an agent plan's **5-hour and weekly limits** is used, as the CLI reports it, never
  estimated from tokens. **Claude Code only so far** (Pro, Max, Ultra), opt-in: `termdeck hooks install --agent claude --limits`.
  A **gauge button** in the top bar shows the % of the limit closest to running out; it is hidden until there is a reading.
  It (or palette → **Plan limits…**) opens a dialog: per account each window with its bar, % used, reset time, a mark where even use
  would be now, when it runs out at this rate, and how old the reading is. After its reset a window says *Reset, no reading since* instead of the old number.
  **Amber** = at least 50 % used and gone before the reset at this rate; **red** = at least 90 % used. Either gives **one alert per
  window and account** (toast and *History*; snooze applies; remembered in `localStorage` `td.limitalerts.v1`). No phone alert.
  An account is a config folder (`~/.claude`, or `CLAUDE_CONFIG_DIR`); all terminals on it share one reading. The server keeps the readings
  in memory (`GET /api/limits`, max 20 accounts), so a reload keeps them and a server restart forgets them.
  *How:* Claude Code gives these numbers only to its status line command, so `scripts/td-limits.js` is put in front of yours and passes the
  input on unchanged; details and limits in [agent hooks](docs/agent-hooks.md#plan-limits). A reading is its own event: it never changes an
  agent's state and never releases a waiting approval. `scripts/limits.test.js` pins both.
  Checked against `/usage` on a signed-in account (Claude Code 2.1.348): same reset times, same 5-hour %; the weekly % was one point lower,
  as Claude Code itself gives it to the status line.
- 🖥️🔌 **Opt-in allow-rules + hard deny-list (#44, phase 2)** — **off by default, none shipped.** A hook-backed
  approval row for a shell command also offers **Always allow…**: a confirm dialog names the scope (the **git
  repo / worktree** containing the agent's working directory, so a `cd` into a subfolder still matches) and
  asks *only this exact command* or *its first two words followed by plain words*. The rule is derived on the
  server from the command you were just shown — the client never sends a pattern, and there is no user regex.
  Matching is literal: exact string, or a prefix on a word boundary **with nothing chained after it** (`;`, `&`,
  `|`, backticks, `$(`, redirects, newlines make a prefix rule not match) **and only plain words after it** — no
  options (`-x`, `--x`), no `name=value`, no quotes, no absolute / `~` / `..` paths, since many tools take options
  that run or write arbitrary things (`npm test src/a.test.js` matches a `npm test` rule; `npm test -- --watch`
  needs a click or an exact rule), the same agent, Bash only, inside
  the scope dir. Stored `0600` in `~/.termdeck/approval-rules.json`; capped at 100; shared safely by several servers
  on one home folder, and an unparsable file is kept aside (`.corrupt-<time>`) rather than replaced. **Visible, never silent:**
  each automatic answer is a toast ("Auto-allowed by rule") and an audit entry (*source: rule*, rule id) next to
  your manual ones; under the queue, *Auto-allow rules* lists them with **✕ delete** and **pause / resume**
  (pause keeps the rules). **Hard deny-list** (`scripts/approval-rules.js`): recursive `rm`, `sudo`, `git push --force` /
  delete / `reset --hard` / `clean`, download-piped-to-shell, `bash -c` / `eval` / interpreter inline code,
  `ssh`/`scp`/`nc`/`rsync`, reading `~/.ssh` / `.env` / cloud credentials, uploads, recursive `chmod`, `kill`
  by name, shell-startup edits, `npm publish`, `DROP TABLE` … — such a request shows a **⚠ reason**, has no
  *Always allow*, is refused by the rule endpoint, and is **re-checked at match time** so even a hand-edited
  rules file cannot cover it. It is best-effort, **not a sandbox**; CI (`scripts/check-rules.js`) pins matcher
  and deny-list behaviour. Same trust as terminal input: a local process that can already drive termdeck could
  also create a rule, so keep the loopback bind / access token. Rules only act through hooks (Claude Code,
  Codex, Copilot) and need no browser open.
- 🔌 **GitHub Copilot CLI hooks (#139)** — `termdeck hooks install --agent copilot` writes `~/.copilot/hooks/termdeck.json`
  (PascalCase events → Claude-style payloads), giving Copilot tabs exact working / waiting / needs-approval state, the
  current tool, **Approve / Deny** from the queue and phone alerts. Verified on Copilot CLI 1.0.93: its
  `PermissionRequest` payload is camelCase with no `hook_event_name`, and only a **top-level** `{"behavior":…}`
  decision is honoured (the Claude-style wrapper is ignored) — both handled in `scripts/td-hook.js` and pinned by
  `scripts/check-hooks.js`. Token totals are not read for Copilot.
- 🔌 **Agent event bridge** — an agent CLI's lifecycle hooks report real state instead of the idle/regex
  guesses. Every PTY gets `TD_ID`, `TD_URL`, `TD_HOOK` and `TD_HOOK_AUTH` (this terminal's own event credential, see *Local
  access*) in its environment (tmux ≥ 3.2: through tmux's `update-environment` for that one command, so the credential is in no process's arguments and other tmux sessions don't inherit it, except one your `tmux.conf` creates at the moment termdeck starts the tmux server; a reattached session gets the current values for its new windows. Older tmux: none of the four); the server also writes its current URL (never a secret) to `~/.termdeck/server.json` (0600, removed on exit) and the helper falls back to it when `TD_URL` is unreachable, so tmux-kept shells keep reporting after a restart on another port; `scripts/td-hook.js` — a dependency-free, silent, never-blocking
  no-op outside termdeck — POSTs `{id,agent,type,tool,detail,files}` to `POST /api/agent-events`, where
  `type` ∈ `prompt_submit | tool_start | tool_end | permission_request | stop | error`. The server pushes
  the event only to that terminal's own browser socket (and replays the last one on reattach). In the
  browser: `permission_request` → red *needs approval* instantly, `stop` → amber *waiting*, anything else
  → *working* (also clears a red flag once you answered). The queue row shows the current tool and file
  (and cost, if an agent supplies one; token totals have their own entry below). A tab that receives events is auto-tagged as an agent and
  its output heuristics stand down; the 8s idle watch becomes a 120s safety net (an Esc-interrupt fires
  no Stop hook). **Without hooks nothing changes.** Setup for Claude Code, Gemini CLI, Codex and GitHub Copilot CLI:
  [docs/agent-hooks.md](docs/agent-hooks.md). **Verified against real Claude Code, Codex and Copilot CLI sessions (#46, #139):**
  captured payloads live in `scripts/fixtures/hooks/` and CI (`scripts/check-hooks.js`) replays them through
  the helper, so a CLI changing its hook format fails the build instead of silently breaking the queue
  (Gemini CLI 0.63.0: `BeforeAgent`/`BeforeTool`/`AfterTool`/`AfterAgent` verified from a real turn and replayed in CI; interactive `Notification` not verified.) Running the real CLIs surfaced and fixed: the hook command is now guarded
  (`[ -z "$TD_HOOK" ] || node …`) because a bare `node ""` errored on every event when the agent ran **outside**
  termdeck — `termdeck hooks install` upgrades old entries in place and leaves hand-edited ones alone; Codex
  `apply_patch` shows the patched file(s) instead of the raw patch text; and Codex needs
  `[shell_environment_policy] inherit = "all"` for hooks to see `TD_*` (documented, and `hooks install` prints a note).
- 🔌 **Events from your own scripts (#224)** — inside a termdeck terminal, `termdeck status --label X --phase Y` labels the
  window, `termdeck notify [--level waiting|failed|done] "text"` raises a toast, a desktop notification and (if opted in)
  the webhook, and `termdeck ask "question"` waits for **Approve / Deny**. Exit codes: 0 ok / approved, 1 denied, 2 no
  answer, 3 could not do it; `ask` gives no answer after 120 s (`TD_APPROVAL_HOLD_MS`) or at once when no browser is open.
  Both label parts show in the window footer, the agent queue and the Live overview (60 characters each; they reset when the
  server restarts). A question puts the plain shell in the agent queue, with its full text, until it is settled: typing in
  the terminal, looking at the tab or an agent's own events don't release it, a browser reload keeps it, and ending the
  script withdraws it. These events never tag a tab as an agent, an allow-rule never answers a question, and every question
  lands in the audit log (source `ask`). A script can act only for its own terminal (`TD_HOOK_AUTH`, 403 otherwise); text
  is untrusted: length-capped, control and direction-changing characters removed, hidden while the privacy shield is on.
  `scripts/report.js`, sent through the agent event bridge (`POST /api/agent-events`), so it works inside tmux and after a
  restart on another port. How to use it: [docs/agent-hooks.md](docs/agent-hooks.md#events-from-your-own-scripts).
- 🖥️ **Broadcast input** — 📢 Cast toolbar toggle / `⌘⌥B`: keystrokes **and inserted snippets** mirror to
  every live shell **in the active project** (not other projects — a cast can't hit shells you can't see).
  Pulsing red state signals ON (destructive — one command hits all of the project's shells).
  **Auto-disarms on project switch** so an armed cast never carries into another context.
  Button is **disabled unless the active project has ≥2 live shells** (a lone shell has nothing to
  cast to); an armed cast auto-disarms if the live-shell count drops below 2.
  Works in **demo mode** too — demo shells count and echo mirrored input, so the showcase can demonstrate Cast.
- 🖥️ **Command snippets** — save reusable commands (palette → *Save snippet…* or `⌘⌥S`, in-app input modal),
  run from the palette's Snippets group **or the 🔖 icon in each terminal's footer**. Both surfaces expose
  per-row **edit ✎ / delete 🗑** (hover or highlight a palette row). In the palette, press → at the end of the
  search to focus Edit, Tab to reach Delete and Esc to return to search. This also works for SSH hosts and custom AI CLI
  presets. The footer menu is
  an anchored dropdown: row-click inserts, the list scrolls when long (thin scrollbar matching the terminal),
  and *＋ New snippet…* stays pinned at the bottom.
  A snippet is *typed* into that shell without a trailing newline, so you review before pressing Enter.
  Stored per-browser in `localStorage` (`td.snippets.v1`) — survives reloads, not synced across devices.
  The footer icon is hidden on read-only log terminals.
- 🖥️ **Command palette** (`⌘K`) — fuzzy search over commands, sessions, snippets, SSH hosts, and AI CLI presets. Command
  rows use monochrome stroke icons throughout — session rows show a filled disc for the active
  project, a hollow ring for other projects. Labels (snippet, SSH host, preset and window names) are always shown as
  text, never as markup, with or without a search highlight.
- 🖥️ **Search & filter** sessions by window name, tab name, or directory, with a visible "filter is on" indicator (`⌘F` when unfocused).
  The filter and match count follow the active project. Clearing or closing search restores the windows and dock chips in every project.
- 🖥️ **Mini-game while you wait** — palette → *Play game* or `⌘⌥G` opens a game overlay.
  Header dropdowns pick the game — **🦖 Dino** (Space/↑/click to jump) or **🐍 Snake**
  (arrows/WASD to steer) — and the **watch scope**: *just this tab* (default), *all tabs in
  this window*, or *every shell in this project*. `P` pauses, `Esc` closes; click/tap fires on
  press (no lag). The games run by time, at the same speed on 60 Hz and 120 Hz screens. Arms on the focused terminal; when a matching shell's command finishes (same
  done-heuristic as command-done alerts) a green in-game banner names it — the game never
  auto-closes, you decide when to leave. Plays solo if no terminal is focused.
  A prompt opened over the game keeps all its keystrokes. Space on the focused Close game button closes the game.
  Each game keeps its **best score** in this browser (survives reloads): the corner reads *score N · best M*, and
  beating it ends the round with *New best: N!*.
- 🖥️ **Long-run nudge** — when any command runs past 20s, a ⏳ *"Still working…"* toast (+ OS
  notification) offers to play a game while you wait; click it to open the game armed on that tab.
  Fires **even while you're watching** the terminal (waiting is the point) — only suppressed if a
  game is already open, an agent tab is running, or the terminal is on the alternate screen (vim, less). Closing the tab or window cancels it. Once it finishes, the ✅ done toast reports the run duration (*"finished in Xs"*).
  A 🎮 icon in each window footer opens the game directly.

## Notifications
- ⚡ **Cheaper resize and hover** — dragging or resizing a window refits its terminal once per frame, and the shell is told about a new size only when its cols/rows really change. The lock-icon hover check runs once per frame. The live overview skips its refresh while the browser tab is hidden and keeps keyboard focus on its tile when it refreshes.
- 🖥️ **Actionable toasts linger** — a toast with a click action (jump to a session, reveal a window…) stays at least 10s, is keyboard-focusable (Tab, Enter/Space to act), and its countdown pauses while the pointer is over it **or** it has focus, re-arming only once both are gone. Sticky (0 ms) toasts stay sticky.
- 🖥️ **Dismiss a notification by keyboard** — every toast has a named dismiss button. On an actionable toast, Tab from the action to the dismiss button and press Enter or Space to close it without opening the session or taking the action.
- 🖥️ In-app toasts, mirrored to native desktop notifications **only when the window is unfocused**
  (opt-in via browser permission: termdeck offers it once, in a toast you click, the first time there is something to tell you
  about; palette → *Enable desktop notifications* asks any time). Hovering a toast **pauses its auto-hide** (so you can read or
  click it, e.g. the game offer); moving the pointer away re-arms the countdown. ✕ dismisses now. A toast with the same
  icon, title and text as one on screen replaces it instead of stacking.
- 🖥️ **Command-done alerts** — a shell you're not watching finishing (prompt returns `$ # % >`,
  bell, or OSC 133;D shell-integration mark) fires a toast/notification. 3s per-tab cooldown on the
  notification only. Trailing escape codes after the prompt (zsh's erase-line, bash/zsh bracketed-paste
  switch) are ignored, so zsh and bash 5.1+ prompts are recognised — before, the prompt was often missed,
  so no *Done* toast came and the long-run nudge fired for commands that had already finished.
- 🖥️ **Failed commands (#48)** — when a command fails in a terminal you are not looking at, its tab and dock chip get a red square
  (no pulse, unlike *needs approval*) and one *Failed* toast replaces *Done*, at most one per terminal every 30 s. Opening the tab, or the next
  command there, clears the mark. A failure you watched happen is never flagged, nor is a buffer replayed after a reconnect. Also in the
  notification history and the snooze count. Two sources:
  - **Exit code**, with the opt-in snippet from [docs/shell-integration.md](docs/shell-integration.md) (zsh, bash, fish; also through tmux 3.3 or newer):
    the shell sends `OSC 133;D;<code>` after each command and the toast names the code. `0`, `Ctrl-C` (130), `Ctrl-Z` (146, 148) and a
    closed pipe (141) are not failures. A shell that already sends it needs no snippet outside tmux.
  - **Messages**, without it: only the last lines before the prompt are compared, each from its start: `command not found` (bash, zsh, dash, fish,
    PowerShell, cmd), `<program>: …: No such file or directory` / `Permission denied`, a Python `Traceback` (not `KeyboardInterrupt`), `panic:` /
    `fatal error:` / `fatal:`, Rust's `panicked at`, Node's `Uncaught` and its closing `Node.js v…` line. The word "error" in a sentence never
    counts. Anything else that fails (`npm test`, `grep` without a match) needs the exit code.
  Agent tabs are left out: agents run into failing commands all the time and handle them. Display only, nothing is stored or sent.
- 🖥️ **Notifications from any program (#353)** — a program that asks its terminal for a notification with an escape sequence (`OSC 9`, `OSC 777;notify`
  or kitty's `OSC 99`) gets a *Notification* toast with its text, the native notification and an entry in the history. Lets an agent CLI
  without termdeck's hooks tell you it is done; most need a setting for it, see
  [docs/agent-hooks.md](docs/agent-hooks.md#notifications-without-hooks). Under tmux (3.3 or newer) only sequences wrapped for tmux arrive.
  - The text is the program's: control and direction-changing characters are removed, 200 characters at most, never parsed, hidden by the
    privacy shield. The toast's title is always *Notification*, so printed text can't pose as *Needs approval*, and it never changes a
    tab's state. One per terminal every 5 s; more are dropped.
  - No toast while you watch that tab (the history still lists it), for a replayed buffer, or in a tab whose agent reports through hooks.
    `OSC 9;4` progress and other numbered `OSC 9` commands are ignored. Not sent to the phone webhook.
- 🖥️ Attention indicators on tabs/dock chips for background output. Only output that changes the screen or rings the bell counts, so a tmux repaint (opening another tab causes one) marks nothing.
- 🔌 **Keep awake while agents work (#281)** — palette: *Keep awake while agents work*, **off by default**. While a terminal
  has an agent working, the server stops the computer it runs on from idle-sleeping: `caffeinate -i` on macOS,
  `systemd-inhibit --what=idle` on Linux (desktop environments that run their own automatic suspend may ignore it). The
  display may still turn off; lid close, choosing Sleep and low battery behave as usual. Not available on Windows. A cup
  with the number of working agents shows in the header while the computer is held awake. It is released 5 minutes after
  the last agent stops, when you switch it off, and when the server exits.
  *Working* comes only from the [agent hooks](docs/agent-hooks.md), never from the output guess: an agent waiting for
  approval, finished or failed does not count (answering its prompt makes it count again; sub-agents it left running do count), so the computer may sleep 5
  minutes after an agent asks. If the tool stops or cannot start, a toast and the palette row say why. Terminals still count with the
  browser closed, as long as their tmux session reports events. A terminal with no event and no output for 30 minutes (an
  interrupted or crashed agent sends no stop) no longer counts, and one hold lasts 8 hours at most, after which it is
  only taken again once every agent has been idle. The setting is stored on the server (`~/.termdeck/keep-awake.json`), so
  it applies to every browser and survives restarts; it is not part of exported settings. `termdeck doctor` shows whether
  the tool is there.
- 🖥️ **Snooze notifications (#284)** — palette: *Snooze notifications 30 min / 1 h / until I turn them on*, *Resume
  notifications*. While snoozed there are no *Done*, *Failed*, *Waiting on you*, *Needs approval* or *Still working* toasts, no native
  notifications, and no phone webhook posts (#84: the browser tells the server the end time; if it can't, the webhook just
  notifies as before). The agent queue, attention dots and LEDs keep working, and an approval is still held and listed. A struck
  bell with the time left shows in the header — click it to resume. The end time is kept in `localStorage`, so a reload keeps
  the snooze and it ends on time; the end shows one toast counting what you missed (*"While snoozed: 2 finished, 1 need
  approval"*; the count is lost on a reload). Not part of exported settings. The webhook follows the browser's snooze (no
  separate switch); a server restart forgets it until the page next loads.
- 🖥️ **Notification history (#352)** — **Sessions → History** (beside *Queue* and *Grid*, also in the Live overview header;
  palette → *Notification history*) lists the last 100 *Done*, *Failed*, *Waiting on you*, *Needs approval* and *Still working*
  notifications (alerts from scripts, #224, and programs, #353, too), newest first, with project, window, tab and time, including those held back by a snooze. The button counts the
  unread ones. Looking at a tab (or closing it) marks its entries read, *Mark all read* clears the rest, and an event on the tab you are already
  watching is never unread. Clicking an entry opens its tab; an entry whose tab was closed stays listed (*closed*) but leads
  nowhere. **Jump to latest unread** (`⌘⌥Y`, palette) opens the newest unread entry in any project. A plan limit alert
  opens *Plan limits* and marks just that alert read, like clicking its History row. After closing the dialog with Esc,
  use the shortcut again for the next entry. The *finished in …* detail is covered by the privacy shield. Names blur when names are
  shielded. Kept in the page's memory only: a reload empties it, nothing is stored or sent to the server.

## Appearance & layout
- 🖥️ Themes — per-terminal or dashboard-wide, searchable picker (`⌘⇧P`). 24 built-in: 17 dark + 7 light (GitHub Light, Paper, Solarized Light, One Light, Catppuccin Latte, Rose Pine Dawn, Gruvbox Light). **Matrix** keeps the neon `#00ff41` for the accent and cursor, but its text is a
  softer green (`#3be278`, 12:1 on black) for long sessions, its dim/comment text clears 4.5:1, and red and yellow keep
  their own hue (coral, lime-yellow) so errors, warnings and `git diff` still read; the other ANSI colours are green-family shades.
  **Import theme…** in the command palette applies a TermDeck JSON, Alacritty TOML (quoted hex colours) or iTerm2
  colour file up to 64 KiB. Alacritty needs a hex background and foreground in `[colors.primary]`. The importer skips
  unsupported tables and symbolic colours. It removes angle brackets and shortens long names derived from filenames.
  Reload and settings export skip invalid saved themes without dropping the others. Settings import still requires valid themes.
  TermDeck derives readable dashboard colours for terminal-only palettes. **Export theme…**
  downloads the dashboard theme as JSON. Custom themes stay in this browser and travel with exported settings.
  Delete a custom theme in the picker to return its windows to the dashboard default (Console if deleting the default).
  Text on accent-filled surfaces (the primary dialog button, hovered menu rows) is picked per theme as near-black or white, whichever contrasts more with that theme's accent (≥4.7:1 across all 24), via the `--on-accent` variable.
  **Readable text on every theme (WCAG AA):** when a theme is applied, its `--text`, `--muted` and `--accent-text`
  (accent used as a text colour) are lifted in 5% steps toward the text colour / white / black until they reach 4.5:1
  on every surface they sit on, so a theme keeps its tint. Fills, borders and glows still use the theme's own `--accent`.
  UI text is never dimmed with opacity (a minimized dock chip is dashed + muted instead of faded).
- 🖥️ **Accessibility** — the ⌘K palette is a combobox + grid (`aria-activedescendant` follows the highlighted row, so
  screen readers announce it while focus stays in the input); theme cards are buttons (Tab + Enter picks a theme,
  `aria-pressed` marks the current one). Picking a dashboard or terminal theme with the keyboard keeps focus on
  the chosen card so Tab continues to the next one. Every button, link and tab shows a focus ring when reached by keyboard.
  **Dialogs** (palette, help, file viewer, live overview, game, confirm / prompt, restore layout, the tour) are
  `role="dialog"` + `aria-modal`: opening one moves focus into it, Tab / Shift+Tab stay inside, and closing it gives focus
  back to where it was — unless the action that closed it focused something itself (a new terminal keeps focus). Their
  close buttons are real buttons; saved-layout rows take Enter / Space. In confirm and prompt dialogs, Enter on a focused
  button does that button (Enter on *Cancel* cancels); elsewhere in the dialog Enter still confirms.
  ⌘K / Ctrl+K leaves the palette alone while a prompt, Plan limits, Restore layout or Search all output is open.
  Tab stays in the dialog, and a palette already under an editor keeps its search when the editor closes.
  Enter in a background terminal or session search can’t accept a pending prompt or send a command to the terminal.
  Escape closes only the top prompt and returns focus to the underlying dialog (for example, back to the Delete button
  in Restore layout). If deleting a layout removes the focused row, focus stays on the dialog until you Tab to another layout.
  While a dialog such as New snippet, Plan limits or Restore layout is on top, the Dir, Theme, Open file and
  mini-game shortcuts leave focus there. The other shortcuts that change the desktop are ignored too: new terminal,
  log, tab or project, closing, minimizing, maximizing, tiling or switching windows, tabs and projects, Cast, the
  sidebar, new snippet, new agent task, review changes and latest unread. The privacy shield shortcut still works there.
  **Keyboard move / resize** — palette → *Move or resize window* puts the focused window in a mode (dashed outline,
  a toast lists the keys): arrows move it, Shift+arrows move its right / bottom edge, 10 px a step (1 px with Alt/⌥);
  Enter or a click elsewhere keeps the change. Esc restores the exact size and position, including the maximized state.
  Movement has the same bounds as dragging. A glued partner moves along
  and a resize that breaks the shared edge unglues them. No key reaches the terminal while the mode is on. (A palette
  command rather than a chord: ⌘⌥/Ctrl+Alt+arrows belong to the browser / OS, and Ctrl+Alt is AltGr on many layouts.)
  **Landmarks** — header (banner, with the brand as the level-1 heading), project tabs and dock (navigation), session
  search (search), window area (main), directory tree (complementary). Toasts are announced (`aria-live="polite"`).
  Guarded
  by an axe-core check in the e2e suite (no findings of any impact across the main surfaces in a dark and a light
  theme) and a contrast check over all 24 themes.
- 🖥️ Dock — bottom session bar with activity/attention indicators, overflow edge hints, and pointer-event drag-and-drop reordering (desktop: immediate; touch: long-press ~250ms to drag, so swiping over chips scrolls the dock).
  Tab to a session name and press Enter or Space to focus its terminal or restore a minimized window. Move to project
  is a separate button. It focuses the first other project. Tab to a destination and press Enter or Space to move,
  or press Escape to return to the dock button. The terminal footer’s local port, snippet and game buttons also work with Enter or Space.
- 🖥️ **Layout split button** — the toolbar *Tile* button tiles in one click (`⌘⌥⇧T`); its **▾** opens a menu with Tile windows, the
  1×1 / 2×1 / 1×2 / 2×2 / 3×2 presets (each drawn as a small grid icon), *Restore minimized (N)* and Fullscreen (`F11` / `⌃⌘F`),
  so everything that arranges windows lives in one place.
- 🖥️ **Responsive toolbar** — below ~1260px the secondary toolbar buttons (Tree, Sessions, Search, Tile ▾, Cast,
  Dir, Theme, Help) collapse into a single **⋯** overflow menu; the brand, connection
  status, `⌘K`, and **New terminal** stay on the bar. Prevents the toolbar overflowing off narrow windows.
- 🖥️ **Phone layout (≤ 600 px wide)** — every window fills the window area (the focused one on top; switch from the
  dock), resize grips and the drag handle hide, the connection text collapses to its LED (screen readers still read
  it) and **New terminal** to its **+**. The page lays out at the phone's own width — before, a 390 px phone got a
  706 px page with the window and toolbar cut off. Each window's desktop size and position are kept and come back on
  a wide screen. Every control is at least 24 × 24 px (WCAG 2.2 target size), on desktop too.
- 🖥️ Muted `© 2026 kiril6 · MIT` credit, bottom-right of the empty desktop only (hides with the
  "No sessions yet" hint once a shell is open).
- 🖥️ **Ambient pixel pets (idle/away screensaver)** — low-opacity pixel critters (a cat, a
  slime, and a bird) walk a *floor strip* along the desktop bottom edge, each with its own wander/pause/groom
  AI. They are **not shown while you're working**: they appear only when the browser tab loses
  focus/visibility **or** the mouse sits idle ~45s, and vanish the moment you return or move the
  mouse. The away/idle detection is shared with the walk-away privacy shield (`away` in `js/matrix.js`).
  With the Matrix rain background on, *auto* pets stand aside while agents work or wait (the rain signals
  them then); on idle they walk in front of the rain, which keeps falling. *Always on* always shows them. Pure CSS box-shadow sprites tinted from the active theme's `--accent`/`--muted`, so they
  recolor with the theme. Decorative only — `pointer-events:none`; they ride above window bodies
  but stay pinned to the bottom band so they never cover terminal text, and sit below the
  toolbar/sidebar/overlays. Resizing or maximizing the window keeps them where they were: they stay on the floor
  (anchored to the bottom edge) and keep their spread across the new width every frame, mid-walk too, so none floats,
  piles up at the edge or slides back from off-screen. Toggle the whole feature with **`⌘⌥P`** or palette → *Toggle pixel
  pets* (paw icon); enabled by default, state saved to `localStorage` (`td.pets.v1`). Fully hidden
  under `prefers-reduced-motion`.
- 🖥️ **Privacy shield** (`⌘⌥X`, palette → *Privacy*) — covers what people watching your screen could read
  (screen-share, streaming, a café): every terminal pane, the file viewer and *Review agent changes*, the
  live-overview tiles, the directory tree, the agent queue's request/tool text, question cards (hidden whole, so
  nothing is answered blind; the row says *Hidden by the privacy shield*), risk and overlap-warning lines, snippet commands, SSH targets and your own AI CLI preset commands
  in the palette (labels only; the hidden text isn't searchable either), and toast message text (our own shield
  toasts stay readable; native notifications drop their body). Find-in-terminal is refused on a covered tab.
  Looks (*Privacy & effects…*): **a plain panel** (default, an empty `--panel` cover), **a strong blur** (16px +
  60% tint) or **Matrix rain** (panel + rain). Optionally it also blurs tab and window names, folders (also in the palette's session list), the last
  command and project names, and hides their hover tooltips (full paths, *Last command*) until names show again. **Top bar**: a *Privacy* split button next to *Theme* — click hides/shows all
  terminals (lit while on); its caret menu has *Hide/Show all*, *this project*, *the focused tab*, *Cover the
  focused tab now* and *Privacy & effects…*. On a tab the global or project shield covers, *Shield this tab* (palette,
  menus, the tab's header button) **shows just that tab** while the rest stay covered, and again puts it back under;
  each says its real state (*On — hidden by the privacy shield*). That exception is never saved and ends whenever a
  shield turns on or off, so the next `⌘⌥X` or walk-away hides everything again. On narrow screens a shield indicator in the top bar turns it off.
  **Hold `⌥`** (alone) to peek — any other key ends the peek so `⌥`+arrow word jumps don't flash the screen;
  long-press on touch. Typing still reaches a covered shell (password prompts while sharing), and a
  *Needs approval* flag and toast still fire (agent name only). **Per tab**: the shield icon in the window
  header or the pane's right-click menu locks one tab; **per project**: palette → *Shield this project*
  opens every terminal in it covered. A tab covered by either lock also has its agent-queue text and
  recent-approval lines hidden (*Approve* / *Deny* stay). While any shield covers a request, *Review plan* and
  *Always allow…* are not offered, because both would show the hidden text. Tab and project locks persist with the layout (`td.state.v5`, saved
  layouts too); the global shield and its options persist in `td.matrix.v1` (exported with the settings), are
  followed by other open browser tabs, and are painted by the `<head>` script before the app loads, so a
  reload mid-stream never shows a frame of output. `?shield` in the URL opens covered (a "streaming"
  bookmark). **From the shell**: `printf '\ePtmux;\e\e]7777;shield\a\e\\'` covers the pane it's printed in, with or without tmux
  (tmux drops unknown sequences, so the command wraps it for tmux and termdeck sets `allow-passthrough on` for its own windows only,
  tmux ≥ 3.3; the bare `\e]7777;shield\a` works only where the shell isn't in tmux, #351) — a sequence
  can only turn the shield **on**, never off (a `cat`'d file must not uncover you), at most once a second,
  and it's ignored for 1.5s after a reattach replays old output. **Walk-away** (*Privacy & effects…*:
  never · 2 · 5 · 10 min idle): covers everything after that long without mouse or keys (losing focus alone
  never does); mouse movement isn't enough to lift it, a click is. A visual cover, **not security**: the
  text is still in the DOM, the clipboard, search and the replay buffer. The pane's xterm screen goes
  transparent (not hidden, so its input stays focusable).
- 🖥️ **Working effect** (focus veil; palette → *Privacy & effects…*, off by default) — what a **working**
  agent's window shows, chosen in plain words under *While an agent is working, its window shows*:
  **Nothing** · **Matrix rain behind the text** · **Blur it** · **Cover it with Matrix rain** · **Cover it with a
  plain panel**. It starts after 3s of *working* (hook events or the output heuristic) and stops as soon as the
  agent waits, at least 1.5s after it started (and won't restart for 2s, so a quick working/waiting flip can't
  flicker it); an **approval** prompt stops it at once. **Rain behind the text** covers nothing: the terminal's
  own background goes transparent (xterm `allowTransparency`, honoured by the WebGL renderer, only on that tab
  while it runs; a theme change keeps it clear and stopping restores the real background) and a faint, slow
  rain (~1.4:1 against the terminal background, backed off per theme so the text keeps at least AA or 90% of
  its own contrast; 24 fps, no bright head glyph) drifts under readable text — you keep typing and
  clicking in it, and it doesn't count toward anything you must dismiss. It is skipped on High Contrast and at
  the step-down's still-frame level. The three **covers** show a pill with only the session · tab name and how
  long it has been working (no command or file text); hover the pane to peek; any key (not a lone modifier) or a
  click ends a cover for this run and still reaches the shell (Esc interrupts as usual); the pill's eye button —
  or *Turn off the working effect for this tab* in the pane menu — opts that tab out (saved with the tab).
  *Cover this tab now* (palette or pane menu) covers any tab — a long build in a plain shell — until a key or
  click (blur when the chosen effect is rain behind the text). Blur: 4px + 20% dim; rain cover: 72% dim + rain;
  panel: 88% dim. A shielded tab gets no working effect (it's covered already).
- 🖥️ **Privacy & effects… dialog** (palette → *Privacy*, desktop right-click menu) — one dialog of plain-language
  dropdowns instead of toggles to cycle through: what a working agent's window shows, what's *Behind the windows*
  (plain or Matrix rain), what *The privacy shield looks like* (plain panel, strong blur, Matrix rain), what *The
  privacy shield hides* (contents, or contents plus names, folders and commands) and *Turn the privacy shield on
  when I walk away* (never, 2, 5 or 10 min idle). Save applies it to every window and toasts a one-line summary;
  Cancel changes nothing. The palette's *Privacy* tab keeps only the quick toggles: *Privacy shield* (`⌘⌥X`),
  *Shield this tab*, *Shield this project*, *Matrix rain background* (each subtitle starts with its On/Off state),
  *Cover this tab now*, and last *Privacy & effects…* (its subtitle is the current summary).
- 🖥️ **Matrix rain** (palette → *Matrix rain background*, desktop right-click menu; off by default) —
  falling katakana/digit columns behind the windows, never behind terminal text. It follows the agents:
  idle drifts (4 rows/s), any agent working speeds up and brightens (10 rows/s), waiting/approval calms it
  down (3 rows/s) so the alerts stand out; it fades out when windows cover the desktop (a maximized window, or
  windows leaving fewer than 3 of 48 sample points of it visible — overlapping windows are not counted twice)
  and while the pets show. Motion is time-based: each column falls at its own speed (60–100%) by the time since
  its last draw, so a skipped frame never stutters or slows it, and the trail fades at a matching rate. Colours come from the theme: trail `--accent`, leading
  glyph `--text` (dark on light themes), and each canvas fades toward transparent so the theme's own
  background shows through (true black on AMOLED). Its opacity is computed per theme so the trail has the
  same faint contrast against `--bg` everywhere (~1.25:1; rain behind text 1.4:1, rain cover 2.2:1, shield rain 2.5:1 on `--panel`).
  **High Contrast** gets no rain at all (covers and the shield fall back to a panel, rain behind text is skipped). Picking the **Matrix**
  theme offers the rain once in a toast; it is never switched on by itself. The **Theme** menu has the
  switches too: in the global view *Matrix rain behind the windows* and *Matrix rain behind the text while an
  agent works*; in a window's own theme view one switch for that window (with *Use default*), plus a link to
  *Privacy & effects…*. Built to cost nothing when off
  (no canvas, no loop) and little when on: 2D canvas only (xterm already spends the WebGL context budget),
  drawn at DPR 1 from a pre-rendered glyph atlas, **one shared `requestAnimationFrame` loop** with fps caps
  (background ≤15, the same while the window is out of focus; covers 30, rain behind text 24), at most **4 canvas draws per frame**
  (round-robin, most overdue first), each pane with its own random seed, at most **4
  animated panes** on screen (extra ones hold a still frame; the slots follow what is visible, so after a project
  switch or a closed window the panes you can see take them over), 0 draws for hidden/minimized panes and a hidden tab
  (the loop then re-checks twice a second instead of every frame). If frames keep taking >3ms for ~2s it
  steps down once — half fps, then still frames (rain behind text stops), then no rain — and never back up that session.
  Resizing the browser window or a pane (maximize, dragging an edge) never restarts the rain: the frame and the columns
  that still fit carry on, new columns start spread over the height, and columns a shorter window cuts off carry on
  at a random height instead of all restarting from the top together.
  `prefers-reduced-motion`: still frames only. Katakana is checked against the installed fonts at startup and
  falls back to digits and symbols where it would render as boxes.
- 🖥️ **Installable as a desktop app (PWA, #1)** — `public/manifest.webmanifest` (192/512px icons, `display: standalone`, relative `start_url`/`scope`) lets Chrome/Edge install termdeck (address-bar icon) and Safari add it to the Dock (*File → Add to Dock*), in its own window without tabs or address bar. No service worker: the app needs the live server anyway, so nothing is cached, so the window always shows what the running server serves. An update is *new package → restart the server → reload the window*: `termdeck update` does the first two (see its entry), a different port being a different address. The manifest link has `crossorigin="use-credentials"` because every request needs the `td_token` cookie, and browsers fetch manifests without credentials by default (otherwise `401`, not installable). The install is bound to the origin (`http://127.0.0.1:<port>`) and so is `localStorage`: pin a fixed port (an explicit `PORT` fails on a clash instead of picking another). The docs suggest **`PORT=17300`**: unassigned at IANA, no known product default, below every OS's ephemeral range (Linux starts at 32768). Not 3000: dev servers (Next.js, Express, Rails…) often take it, and an app installed on `:3000` would then open their page. The code default stays 3000, so plain runs don't move; an app already installed on `:3000` should keep `PORT=3000`. On a new origin, ⌘K → *Export settings…* / *Import settings…* and *Save layout as…* / *Restore layout…* bring the setup back. The installed app is only a window onto the running server: if the server is down it shows a browser error page, so use `termdeck autostart install --port 17300` (the same port) to start it at login. The hosted demo (`docs/app/`) carries the same manifest.
- 🖥️ **Help / About** — the **? Help** button (and `?`) opens an overlay: a one-paragraph "what is
  this" intro at the top, then the full keyboard-shortcut reference. The empty desktop also shows a
  *What is this?* button that opens the same overlay with a click, Enter or Space. The intro
  line shows the running **app version** (`v1.0.0 · …`), fetched from `GET /api/version` which the
  backend reads from `package.json` — one source of truth, no hardcoded string. Silent in demo/no-backend.
  A **Feedback** line links to GitHub Discussions and the issue form (also at the end of `termdeck --help`
  and in the README). Plain links only — no telemetry, no prompts. Shown in the hosted demo too.
- 🖥️ **Shortcut labels are OS-aware everywhere** — `navigator.platform` picks mac (`⌘`/`⌥`) vs
  Windows/Linux (`Ctrl`/`Alt`). Dynamic labels use the `kbd()` helper; command-palette key hints
  use `osKeys()` (glyph combo → per-OS `<kbd>` tokens); static help-panel/top-bar/hint labels **and
  all `title` tooltips** are rewritten at load for non-mac. `<html>` gets an `is-mac` class (mac-only
  inner letter-spacing so `⌘K` reads as `⌘ K`). Handlers accept `metaKey || ctrlKey`.
- 🖥️ **Browser-reserved combos avoided** — actions the browser/OS hard-owns (`⌘T` new-tab, `⌘W`
  close-tab, `⌘L` omnibox, `⌘⇧B`/`⌘⇧T`/`⌘⇧N` bookmarks/reopen/incognito, `⌘M` mac-minimize) are
  bound to `⌘⌥…` / `Ctrl+Alt+…` instead, matched by `e.code` so mac's Alt-mangled `e.key` (`⌥T`→`†`)
  doesn't break them. **AltGr is typing, not a shortcut**: on Windows/Linux European layouts AltGr arrives as
  Ctrl+Alt (AltGr+7 is `{` on German, AltGr+X is `ź` on Polish), so the handler ignores keys with the `AltGraph`
  modifier and those characters reach the terminal. The `Ctrl+Alt` shortcuts also work while a terminal has focus on
  Windows/Linux (xterm used to take them as terminal input); other `Ctrl+Alt` keys still go to the shell. Known gaps: tab/project cycle (`⌘[` `⌘]` `⌘⇧[` `⌘⇧]`) still
  collides with mac Chrome history/tab-nav — works on Windows/Linux; Firefox keeps `Ctrl+Shift+P`/`⌘⇧P` (private
  window) for itself, so open the theme picker from the Theme button or the palette there; on Ubuntu/GNOME the
  desktop takes `Ctrl+Alt+T` (system terminal) — use *+ New terminal* or the palette.

## Persistence & safety
- 🖥️ Layout (windows, projects, themes) saved to `localStorage` (`td.state.v5`, `td.theme.v2`),
  debounced 300ms.
  Every key is named `td.<name>.v<N>`; five older spellings (`td-tour-done`, `td-pal-recent`, `td-follow`, `td-hidden`,
  `td_ov_filter`) are carried over to the new names once on load. A saved `td.state.v5` layout from an older build is
  pinned by an e2e test, so a format change has to come with a migration. Reading storage never throws: with site
  storage denied the app still starts (nothing is remembered).
  The applied theme's colours are also cached (`td.themevars.v1`) and painted by a one-line script in `<head>` before
  the app scripts load, so a light theme doesn't flash dark on reload; transitions stay off until the theme is applied.
- 🖥️ **Export / import settings** — palette → *Export settings…* downloads `termdeck-settings.json`
  (`{termdeck:"settings", version:1, settings:{…}}`) with this browser's theme, terminal font, scrollback, snippets, SSH
  hosts, AI CLI presets, pets and the tree / overview toggles — not the window layout (*Save layout as…*) and nothing
  per-tab (lock, caches, usage, plan-limit alerts, the tour, the notification offer, review comments). *Import settings…* takes only those known keys with string values, asks first
  (it warns that snippets and AI presets run commands), writes them over the same keys here, and reloads; terminals
  reconnect. If the browser refuses a write, TermDeck tries to restore the previous settings and warns if any
  could not be restored. A file from a newer format, invalid JSON or a non-settings file is refused with a toast.
  Saved snippets, SSH hosts and AI CLI presets load only entries with the text fields they need (a name and a
  command or target); others, from a hand-edited file or an older build, are skipped instead of breaking the palette.
- 🖥️ **Single-instance guard** — a timestamped `localStorage` lock + heartbeat elects one active
  tab; extra dashboard tabs go passive behind an overlay so they can't clobber shared state. The active
  tab reloads only when another tab takes over; if it stalls past the lock's 5 s lifetime (busy main thread,
  throttled background tab) it just reclaims the lock instead of reloading itself.
- 🖥️ **Confirm before losing shells** — `beforeunload` native prompt on browser close/refresh when
  any shell is live; in-app modal for app-controlled closes (`⌘⌥W`, window ✕, dock chip, delete project).
  The in-app modal only fires when a command is actively running — closing an idle shell (sitting at its
  prompt, nothing running) skips the confirm.

## Backend / security
- 🔌 **Loopback bind** by default (`127.0.0.1`); `HOST=0.0.0.0` (or an IP) to expose, with a warning.
- 🔌 **Local access (sign-in once per browser)** — any program on the machine can reach a loopback port (another OS user,
  or an agent running inside termdeck), so every HTTP request and WS upgrade needs the `td_token` cookie (401 otherwise).
  The browser gets it from a `/?t=<token>` link: the tab termdeck auto-opens on start carries it, `termdeck open` opens
  (and prints) it, and visiting it sets an `HttpOnly; SameSite=Strict` cookie and redirects (plus `Secure` when it
  arrives on a `TD_ALLOWED_HOSTS` name with `X-Forwarded-Proto: https`, i.e. through an https proxy). **Loopback:** the secret is
  kept in `~/.termdeck/token` (0600, created on first start) and the cookie lasts 400 days, so a restart needs nothing;
  started without a terminal (launchd / systemd) the banner prints the URL without the secret. A browser without the
  cookie gets a *This browser isn't linked yet — run `termdeck open`* page; an open tab that loses it shows a sticky
  *Signed out* toast. On the default bind, a page opened as `localhost` is redirected (302) to the same URL on
  `127.0.0.1` — path and `?t=` link kept, `/api/*` untouched — so one sign-in covers both spellings and the
  duplicate-tab check (per-host `localStorage`) sees every tab. **Remote** (non-loopback `HOST` or `TD_ALLOWED_HOSTS`): a random per-start token instead, printed
  in the URL; restart = new token. Terminals never get the secret: each gets `TD_HOOK_AUTH` (an HMAC of it for that
  terminal id), which only authenticates `POST /api/agent-events` for that terminal. Not a sandbox: a process that can
  read your files can read the secret too.
- 🔌 **WS Origin + Host validation** — rejects the upgrade unless both resolve to a known localhost
  name (blocks cross-site / DNS-rebind attacks on the shell socket), and requires the sign-in cookie (see *Local access*). A `Host` that isn't a plain `host[:port]` is refused, here and on every `/api/*` route.
- 🔌 **`TD_ALLOWED_HOSTS`** — opt-in, comma-separated, exact-match hostnames added to the Origin + Host check so a
  reverse proxy like `tailscale serve` works while the server stays on loopback. No wildcards; unset = localhost only.
  Setting it switches to a per-start access token (see *Local access*).
- 🔌 **`/api/agent-events` hardening** — same `apiGuard` Origin/Host check as every `/api/*` route; authenticated by
  the terminal's own `TD_HOOK_AUTH` header (or the browser cookie). Without it an event is **display only**: never held
  for Approve / Deny, never answered by a rule, its text never reaches a phone alert, and it can't clear or hide a request already waiting for your click; JSON only, 64KB body cap, `type` whitelist, unknown/log-only terminal ids → 404,
  fields whitelisted and length-capped, 30 events/s per terminal (429), shown via `textContent`. An event
  can never write to a PTY — it only changes what the UI displays; termdeck still never answers without your click or a rule you opted in to (see *Approve / Deny*, *allow-rules*).
- 🔌 **`/api/git/root` + `/api/git/worktree` + `/api/git/diff` + `/api/git/finish`** — git repo detection, worktree creation
  and read-only diff for the agent-worktree flow, behind the **same** `apiGuard` as the rest. Worktree
  creation writes to the repo but grants no capability a shell in that repo doesn't already have
  (`git worktree add` is one command); **nothing deletes except the opt-in cleanup of *Finish agent task*** (`git worktree remove` / `git
  branch -d`, never forced, only termdeck-made worktrees) — no `-D`, no reset. Branch names are validated against a strict pattern and every git call uses `execFile` with an
  argument array (no shell), so a branch name or prompt can't inject a command. Local git calls time out after 60 s
  (`git took longer than 60 s`) and never prompt for credentials, so a held lock or a huge repo can't hang a route.
- 🔌 **`/api/ls` + `/api/reveal` + `/api/read`** — sidebar-tree filesystem read, OS-file-manager reveal,
  and file-text read for the in-app viewer (2 MB cap, NUL-byte binary detection), all behind the
  **same** Origin+Host guard as the WS (`apiGuard`) so a cross-site page can't read the disk. `apiGuard` also rejects
  `Sec-Fetch-Site: cross-site` for every route (a cross-site `<img>`/`<script>` sends no `Origin`), and the routes that
  launch a program on the host — `/api/reveal`, `/api/open`, `/api/open-editor` — are **POST-only** (JSON `{path}`).
- 🔌 **Baseline response headers** — every response carries a Content-Security-Policy and
  `X-Frame-Options: SAMEORIGIN` (no other site can frame termdeck and trick a click on Approve or Merge; the viewer's
  own PDF preview still frames), `X-Content-Type-Options: nosniff` and `Referrer-Policy: no-referrer`. The policy:
  `default-src 'self'`; scripts only from termdeck itself plus `index.html`'s inline boot-theme script, allowed by its
  SHA-256 hash (computed from the file at start); `style-src 'self' 'unsafe-inline'` (xterm.js and the markup set
  inline styles); images also from `data:`/`blob:`; `connect-src 'self'` (CSP3 browsers count same-host `ws:`/`wss:` as `'self'`); `object-src 'none'`;
  `base-uri 'none'`; `form-action 'self'`; `frame-ancestors 'self'`. `/api/raw` (the viewer's media/PDF bytes) keeps only
  `frame-ancestors 'self'`, so the browser's PDF viewer works; an SVG there gets its own `sandbox` policy. An e2e test
  boots the live app under the policy and fails on any violation.
- 🔌 Express static server + `ws` WebSocket PTY multiplexer; node-pty (standard or Linux prebuilt fork).
- 🔌 **Fully offline** — xterm.js + addons (the scoped `@xterm/*` packages, 6.0) are served locally from `node_modules` at `/vendor/@xterm/…` (no CDN); after `npm install` the app needs no internet.
- 🖥️ **Unicode 11 character widths** — the unicode11 addon is on, so emoji and CJK take two cells as modern shells and TUIs (vim, htop, Claude Code…) count them; with xterm's default Unicode 6 table, lines with emoji drifted out of line.
- 📄 **Remote access docs** — `docs/remote-access.md`: Tailscale Serve (recommended), SSH tunnel, LAN bind.
- 🔌 **Session log on exit** — with `TD_LOG_DIR` set, a shell's buffered output (ANSI stripped, last `TD_BUFFER` bytes)
  is written to `<dir>/<timestamp>_<id>.log` (dir `0700`, file `0600`) when the shell actually ends (kill / process exit).
  Browser disconnects don't write a log — reattach/replay is unchanged. Off by default (output can contain secrets). The same redaction as *Save output* runs on the log, the approvals audit log's `detail` and the webhook's `detail` (#226); `TD_REDACT=0` turns it off on the server. Pattern-based best effort, pinned by `scripts/redact.test.js`.
- 🖥️ **Clickable file paths** — `path/file.ext`, `./x`, `~/x`, `/abs/x`, optional `:line[:col]` in terminal output become links
  when `/api/stat` confirms a regular file (relative paths resolve against the tab's live cwd). Click opens the file viewer
  scrolled to and highlighting that line (markdown opens as raw source for a `:line` link). Live mode only; no-op in demo.
- 📄 **Known limits** — a README section stating plainly what termdeck doesn't do (reboots end shells, heuristic agent state without hooks, no answering without your click or an opt-in rule, remote-access caveats, caps, Windows differences, demo has no backend).
- 🔌 **`termdeck autostart install|uninstall`** — sets up start-at-login without hand-editing (`scripts/autostart.js`):
  a launchd agent `~/Library/LaunchAgents/com.termdeck.plist` (macOS; `launchctl bootstrap`/`bootout`) or a systemd
  **user** unit `~/.config/systemd/user/termdeck.service` (Linux; `daemon-reload` + `enable --now`). No root.
  Fills the real `node`/`server.js` paths, `NO_OPEN=1`, a pinned `PORT` (`--port`, default 3000; the docs suggest `--port 17300` for the desktop app) and a `PATH`
  with node's, tmux's and git's dirs (service managers start with a minimal one); `HOST` only if `--host` is given,
  with a warning for non-loopback. Previews the whole file and the exact commands first; `--dry-run` writes/runs
  nothing; confirm unless `--yes` (non-terminal without it refuses). Idempotent (an identical file is left alone), but
  the service is **always reloaded** (so re-running it also restarts the server; `termdeck update` is the way to update); `uninstall` stops the service and removes only a file it recognises (a foreign file
  is never overwritten). Paths are XML/systemd-escaped; the macOS log is pre-created `0600` because a non-loopback
  start logs the token URL; the access token is never written to the unit. Refuses to install from the temporary
  `npx` cache (it can be deleted). Verified on macOS (install → serving → idempotent → uninstall → clean); the
  systemd path is covered by a rendered-file check only.
- 📄 **Autostart templates** — `docs/autostart/` ships a launchd plist (macOS) and a systemd user unit (Linux), plus SSH-tunnel/Tailscale remote-access notes.
- 🔌 **Auto-open browser** on `npm start` — launches the dashboard in the default browser
  (OS opener: `open`/`start`/`xdg-open`). `NO_OPEN=1` skips it; `BROWSER=<name|path>` picks a
  specific browser (e.g. `BROWSER="Google Chrome"` on macOS, `BROWSER=firefox` on Linux).
- 🔌 `/debug` page — dumps env and tries each shell candidate when shells won't start.
- 🔌 **Command line** — `termdeck open` opens the running dashboard signed in (prints the link; `--no-open` prints only;
  refuses in remote mode, whose token is only printed at startup). `termdeck --help`, `--version`, `--port <n>`, `--host <addr>`, `--no-open` (flags are applied
  as the equivalent env vars *before* the server boots and win over existing ones; a bad value or unknown flag prints
  help and exits 2; works through `npm start -- --port 4000` too). No argument-parsing dependency (`scripts/cli.js`).
- 🔌 **`termdeck hooks install|uninstall`** — sets up the agent hooks without hand-editing JSON (`scripts/hooks.js`).
  `--limits` also reads Claude Code's plan limits (#282): it wraps your `statusLine` command; `uninstall` restores it exactly.
  Detects Claude Code (`~/.claude/settings.json`), Gemini CLI (`~/.gemini/settings.json`), Codex
  (`~/.codex/hooks.json`) and GitHub Copilot CLI (its own file `~/.copilot/hooks/termdeck.json`, deleted again on uninstall) by their config dir (`--agent` forces one and creates its file). **Merges** the
  `node "$TD_HOOK" <agent>` entries into each event's list — your existing hooks and every other key are kept, a
  second run is a no-op, `uninstall` removes only our entries. Shows **only our entries** (never other settings,
  which may hold secrets), asks to confirm (`--yes` skips, `--dry-run` writes nothing, a non-terminal without
  `--yes` refuses), writes a timestamped `.termdeck-bak-…` backup (only the newest 3 per file are kept — they are full copies that may hold API keys; only names of that exact form are ever removed), then writes atomically through symlinks (dotfile
  managers) keeping the file's mode, indent and trailing newline. A file that isn't valid JSON, or has a
  wrongly-shaped `hooks`, is reported and left untouched while the other CLIs still proceed (exit 1). The
  event table lives in one place and `scripts/check-hooks-docs.js` (run in CI) fails if
  [docs/agent-hooks.md](docs/agent-hooks.md) drifts from it. Only runs on this explicit command, never on start.
- 🔌 **`termdeck update`** — one command for *new package → restart* (`scripts/update.js`, own flags, runs before the server boots). Asks the npm registry for the latest release (same check as the app's *Check for updates*; `TD_UPDATE_URL` overrides the URL for tests); up to date → says so, exit 0. `--check` stops there and only reports. Otherwise it updates only a **global npm install** (`npm root -g` must contain this copy): a clone, pnpm/yarn or a project install is told to update itself, the temporary `npx` cache is told it already fetches the latest. Shows the exact commands (`npm install -g @kiril6/termdeck@<version>`, pinned to what it reported) and asks (`--yes` skips, `--dry-run` shows only; a non-terminal without `--yes` refuses). Then, **if a start-at-login service exists** (`autostart.js` `buildPlan().restart`: `launchctl kickstart -k gui/<uid>/com.termdeck`, or `systemctl --user restart termdeck`), restarts it last: the service file points at the package folder and keeps its port and host, so nothing is retyped. The success line is printed *before* the restart, since run from a TermDeck terminal the restart can end that process. Terminals not under tmux end with the restart. Without a service it tells you to restart termdeck yourself. Windows: installs, never restarts.
- 🔌 **`termdeck doctor`** — offline self-check (`scripts/doctor.js`), run in a child process so the server never starts:
  Node version, node-pty (and the macOS `spawn-helper` execute bit — missing after `npx`/global installs; doctor restores it, as the server does on start, so the shell check below is honest), a shell actually spawns, tmux present and ≥ 3.2 (needed
  for the agent-hook env), git, whether the port is free — the pinned `PORT`, else the port of the last run
  (`~/.termdeck/last-port`), else 3000, and it says which (`17300 (last run)`); a pinned `PORT` that's busy is a
  failure, otherwise a warning (the last run's port busy = termdeck may already run there; 3000 busy = the server
  will move) — network exposure / token state, wildcard `TD_ALLOWED_HOSTS`, `TD_*` numbers that would
  silently fall back to defaults, `TD_LOG_DIR` writability, and the keep-awake tool (#281; a warning only when the setting is on
  and the tool is missing). Each problem prints its fix. Exit 0 = all good,
  1 = any warning/failure. No network calls; plain text when piped or `NO_COLOR` is set.
- 🖥️ **Layout presets + Alt+N (#51)** — the toolbar Tile **▾** menu or palette commands *Layout 1×1 / 2×1 / 1×2 / 2×2 / 3×2* (columns × rows) arrange the active
  project's windows in a fixed grid with no overlap (*Tile windows* still picks a grid automatically; floating stays the
  default). Windows beyond the cell count are **minimized** (focused one kept), never closed; *Restore minimized* brings
  them back. `⌥/Alt+1–9` focuses (and un-minimizes, switching project if needed) the Nth window of the active project in
  creation order. Rule: plain Alt+digit is ignored while typing in an input or a terminal (it's a readline Meta key there);
  `⌘⌥/Ctrl+Alt+1–9` works everywhere, including inside a terminal. Matched by `e.code`, so macOS Option works. In the Help overlay.
- 🔌 **Phone notifications webhook (#84)** — `TD_NOTIFY_URL=<http(s) url>` makes the server POST one short JSON body
  (`event, project, session, tool, detail, url`) when an agent hook event matches `TD_NOTIFY_EVENTS` (default
  `permission_request`, which includes a script's `termdeck ask`; also `stop` (not while sub-agents still run), `error`, `notify`, …). Works with ntfy.sh (sends `Title`/`Click` headers, so a tap opens
  termdeck), Slack/Discord/Home Assistant webhooks or any script. Node-core `http(s)`, no dependencies. Max one per terminal
  per event type per 60 s; 5 s timeout; fire-and-forget, one warning on failure, never affects the terminal. `detail` (the command / file
  path) is left out unless `TD_NOTIFY_DETAIL=1` (commands can hold secrets). Unset = no network calls. `termdeck doctor` validates the URL. The `url`
  (`/#t=<terminal id>`) deep-links: opening it switches to that project and focuses/flashes the terminal. It starts with the `TD_ALLOWED_HOSTS` address a signed-in browser last used (so it opens on your phone behind Tailscale Serve), else the server's own address; never with anything from the event's request. An event without the terminal's `TD_HOOK_AUTH` sends only `event`, `project` and `url`. Hook events only —
  heuristic waiting states stay in the browser. Setup: [docs/remote-access.md](docs/remote-access.md).
- 🖥️ **Last command + detected port in the window footer (#22)** — beside the cwd badge, the active tab shows `$ <last command>`
  (hover for the full text) and, for dev servers, a **globe icon** in the footer action group, left of the snippet icon (tooltip = the port; click opens `http://localhost:PORT` in a new tab when termdeck itself is open on localhost; over a tunnel/proxy such as Tailscale Serve that port isn't reachable from your device, so it's info only). **Right-click** the globe for *Open*, *Copy URL* and, last, *Stop server*: `POST /api/stop-port` takes only the terminal id + port, finds the listener with `lsof`, and SIGTERMs it only if it is the terminal's own shell tree (404 otherwise; macOS/Linux, not Windows). Both are
  heuristics kept deliberately conservative: the command is what you *typed* at Enter, recorded only when the line was plain
  typing (backspace OK; history recall, tab-complete or cursor keys make it unreliable, so nothing is recorded), not in a
  full-screen app or agent tab (under tmux, which draws on the alternate screen itself, the server tells the browser per poll whether a program
  inside the pane — vim, less — is open, `{type:'alt'}` from the 1.5 s tmux poll; the first key of a line and Enter ask for a fresh one, ~60 ms, so only a line pasted together with its Enter
  can meet an old answer; keys typed into such a program, or into a pager waiting at `:` or `(END)` as in `git log`, never count as part of the next command (keys typed while that program is just closing or redrawing make the line unreliable, so nothing is recorded); the same flag decides the *Still working…* offer), and not answering a `password:`/`passphrase:`/`token:`-style prompt. Known secret shapes typed as arguments (`export API_KEY=…`) show as `[REDACTED]` (pattern based, best effort). The port is the latest
  `localhost` / `127.0.0.1` / `0.0.0.0` / `[::1]` `:PORT` in the current output (ANSI stripped; on reattach only the screen
  tail is scanned) and clears when the prompt returns. Browser-only, per tab, never sent to the server or saved.
- 🔌 **`termdeck uninstall`** — removes what termdeck set up, after one confirmation listing every step (`--dry-run`
  previews, `--yes` skips the prompt, a non-terminal without `--yes` changes nothing): agent hooks (`hooks uninstall
  --agent all`, which backs each file up first), start-at-login (`autostart uninstall`, macOS / Linux), termdeck's own
  `td_*` tmux sessions (their shells stop; other tmux sessions are untouched), `~/.termdeck` and the legacy
  `~/.termdeck-tmux-optout`. Refuses while a termdeck server is running. Keeps, and lists, the agent-settings backups,
  `TD_LOG_DIR` and the browser's site data; the package itself stays `npm uninstall -g`. Pinned by `scripts/uninstall.test.js`
  (throwaway HOME and its own tmux socket).
- 🔌 **`npx` runnable** — `npx @kiril6/termdeck` fetches the released npm package and launches the server with no clone (`bin: termdeck`, shebang on `server.js`). The docs only show the npm package (tagged, CI-gated releases), not `npx github:…`, which runs whatever is on `master`. The package ships only the runtime files (`files` lists each runtime script; `scripts/check-pack.js` in CI fails if a shipped file needs one that isn't listed, or if a test / dev tool is shipped). Runs correctly as an installed dependency (npx / `npm i -g`), not just from a repo clone: `/vendor/*` assets resolve xterm via `require.resolve` (deps get hoisted to a parent `node_modules`, so `__dirname/node_modules` would 404), and node-pty's `spawn-helper` is `chmod +x`'d at startup on macOS (installs that skip `install.js` leave it non-executable → `posix_spawnp failed`). tmux/durable-session support only if `tmux` is on the host (offered for install on first interactive run — see Durable sessions).
- 🔌 **Auto port fallback** — default port is 3000. If it's busy and `PORT` wasn't set, the server walks up to the next free port automatically (3001, 3002, … up to 20 tries) and prints which one it landed on — so `npx` still works when 3000 is taken. A port is a **browser origin** (`localStorage` — windows, projects, themes — and the sign-in cookie stay with it, #245), so each run records its port in `~/.termdeck/last-port`, and an unpinned run that lands elsewhere — 3000 busy, or back on 3000 after a fallback — gets a yellow ⚠ banner note saying the saved workspace is on the old port and how to get it back (restart on that port, `PORT=<n>`, or ⌘K → *Export settings…* / *Import settings…*; `PORT=<n>` / `--port` pins one). `/api/version` then also returns `movedFrom` (the old port), and the app shows a sticky *Saved workspace is on :<port>* toast (click → ⌘K filtered to *Export / Import settings*), once per old port: it is remembered (`td.portNotice.v1`) only when closed or clicked, so a reload under the first-run tour doesn't lose it. A machine where 3000 is always busy lands on the same fallback port each time, so it isn't nagged. Not on the very first run (no `~/.termdeck/token` yet: nothing is saved anywhere), which keeps the short *(port 3000 was busy)* line; after an upgrade with no `last-port` yet, the last port counts as the default one. If you **explicitly** set `PORT`, it's respected: it waits up to 5 s for the port (a server being replaced, e.g. by an autostart restart, may still hold it), then fails loudly with a `PORT=<n+1>` hint rather than silently moving. If `~/.termdeck/server.json` names another termdeck server that is still running, the banner warns (pid + URL): both work and share `~/.termdeck`, but it is usually one left running. `HOST=0.0.0.0` (or a LAN IP) still binds where you ask.

## Modes
- 🖥️ **Live** over `http(s)://` (real shells). **Demo** over `file://`, with `?demo` in the URL, or on a `github.io` host (no backend, UI preview with a fake shell).
- 📄 **Hosted demo** — `npm run build:demo` produces a static, backend-free copy under `docs/app/` (vendored xterm with each package's MIT `LICENSE`, relative paths) for GitHub Pages. Served at [kiril6.github.io/termdeck/app](https://kiril6.github.io/termdeck/app/?demo).
