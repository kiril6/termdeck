# Changelog

User-facing changes per release, newest first. Shown in the app under Help → What's new.

## 1.38.3
- **Fixed: old tab blinking** — opening a new tab no longer makes the previous one flash as unread, and an idle tab no longer pulses a green *working* dot.
- **Fixed: review comments** — a comment edited in another tab while the send picker is open stays unsent, so *Remove sent* can't delete a draft the agent never saw. Thanks to @sraizada42.
- **Fixed: settings import** — if the browser refuses a write, your previous settings are restored, and you are warned if some could not be. Thanks to @sraizada42.
- **Fixed: mini-game keys** — a prompt opened over the game gets all your typing, and `Space` on *Close game* closes it. Thanks to @sraizada42.
- **Fixed: theme picker** — picking a theme with the keyboard keeps focus on its card. Thanks to @sraizada42.

## 1.38.2
- **Fixed: `/` behind a dialog** — with the file tree open, `/` no longer moves the keyboard to *Find files* behind an open dialog. Thanks to @sraizada42.
- **Fixed: Search all output** — changing the query clears the old results at once, so `↓` can no longer move to a result that is about to disappear. Thanks to @sraizada42.

## 1.38.1
- **Fixed: shortcuts behind a dialog** — while a dialog such as *New snippet* or *Plan limits* is open, shortcuts for a new terminal, log, project, snippet or agent task, closing, minimizing, tiling or switching windows, tabs and projects, and the sidebar now wait until you close it. The privacy shield shortcut still works over a dialog. Thanks to @sraizada42.
- **Fixed: first-run tour** no longer takes the keyboard while you type in session search or the Dir or Theme popover. Thanks to @sraizada42.
- **Fixed: a start folder typed as `~/…`** opens the shell in that folder, not in your home folder.
- **Fixed: file tree on Windows** — *Follow focused terminal* keeps the drive (`D:\`) or network share as the top folder and recognises folders under your home folder. Thanks to @sraizada42.
- **Fixed: keyboard focus** stays where you are when Live overview reorders its tiles, while *New agent task* checks your input, and after a slow delete in *Restore layout*. *Check for updates* in Help now works with `Enter` and `Space`. Thanks to @sraizada42.

## 1.38.0
- **Keyboard access** — window and project tabs, dock chips, footer buttons, the file tree, its menus and *Move to project* now work with `Tab`, `Enter` and `Space`. `F2` renames a tab or project, `Shift+F10` on a tree row opens its menu, and `→` on a palette result reaches *Edit* and *Delete*. Each notification has a dismiss button you can reach by keyboard. Thanks to @sraizada42.
- **Import and export themes** — ⌘K → *Import theme…* reads an iTerm2, Alacritty or TermDeck JSON theme and gives it readable dashboard colours; *Export theme…* saves yours as JSON. Imported themes stay in this browser and travel with exported settings. Thanks to @sraizada42.
- **Reopen closed window** — ⌘K → *Reopen closed window* brings back the last window you closed, with its place, name, theme, tabs and folders, in new shells. Run it again for the one before, up to 10. No command runs by itself; an agent is resumed only if you click. A page reload forgets the list.
- **Changed: the selected tab is kept** — after a page reload each window shows the tab you had selected, not the last one. Thanks to @sraizada42.
- **Changed: Jump to latest unread** (`⌘⌥Y`) includes plan limit alerts and opens *Plan limits* for them. Thanks to @sraizada42.
- **Fixed: ⟳ Restart** typed `[object Object]` into the new shell after a command had run in the old one (since 1.37.0). A restarted agent now resumes its session instead of getting its task prompt again.
- **Fixed: dialogs keep the keyboard** — `Enter` and `Esc` act only on the dialog on top, so `Enter` in a terminal or search box behind it can no longer confirm it. ⌘K, the Dir, Theme, Open file and game shortcuts and the first-run tour no longer take the focus from an open dialog. Thanks to @sraizada42.
- **Fixed: projects** — window shortcuts such as *Close window* no longer act on a window in another project, *Cast* updates when you move a window to another project, and terminals stay clickable after you switch projects during a search. Thanks to @sraizada42.
- **Fixed: Move or resize window** — `Esc` restores the exact size and position, including a maximized window. Thanks to @sraizada42.
- **Fixed: file tree on Windows** keeps the drive (`D:\`) or network share as its top folder when you go up. Thanks to @sraizada42.

## 1.37.0
- **Search all output** — ⌘K → *Search all output…* finds text in the history of every open terminal, in all projects, and jumps to the line. Match case and regex are optional.
- **Comment on the diff** — in *Review agent changes…*, select lines and click *Comment…*; *Send N comments to agent…* types them all into the agent's terminal as one message, each with its file and lines. Nothing runs until you press Enter.
- **Failed commands are flagged** — a command that fails in a terminal you are not looking at leaves a red mark on its tab and dock chip, with one *Failed* notification. Common error messages are recognised without setup; the optional shell snippet adds exact exit codes, so `npm test` counts too. [Get the snippet](https://github.com/kiril6/termdeck/blob/master/docs/shell-integration.md).
- **Plan limits (Claude Code, opt-in)** — see how much of the 5-hour and weekly limits is used and when they reset, with one alert if you are about to run out. Turn it on with `termdeck hooks install --agent claude --limits`. [Details](https://github.com/kiril6/termdeck/blob/master/docs/agent-hooks.md#plan-limits).
- **Tabs named after the session** — a tab you haven't renamed shows Claude Code's own session name (set it with `/rename`). A name you give the tab always wins.
- **Notifications from any program** — a program that asks its terminal for a notification (`OSC 9`, `OSC 99` or `OSC 777`) now gets a toast, a native alert and an entry in the history. Agent CLIs without hooks can use it; most need a setting. [Setup](https://github.com/kiril6/termdeck/blob/master/docs/agent-hooks.md#notifications-without-hooks).
- **Rovo CLI preset** — Atlassian's Rovo CLI is in the agent list. Type the prompt in its terminal: it can't be filled in for you. Thanks to @sraizada42.
- **Changed: find and save in tmux shells** — `⌘F` and *Save output…* now reach the whole history tmux keeps, not only the rows on screen. `⌘F` opens the search window there, and saved output is plain text without colours.
- **Changed: shells get a UTF-8 locale** — when termdeck runs without one (for example started at login), new shells get `LANG` set, so accented characters show and can be typed. A locale you set is never replaced.
- Fixed: accented characters showed as `_` in tmux shells when termdeck had no UTF-8 locale.
- Fixed: in tmux shells the last command was missing from the footer and the *Still working…* offer never came.
- Fixed: *New agent task…* could use the settings of another preset when two presets share a command.
- Fixed: closing a dialog opened from the file viewer or the review moved the keyboard to the terminal behind it.

## 1.36.0
- **Notification history** — *Sessions → History* lists the last 100 *Done*, *Waiting on you*, *Needs approval* and *Still working* notifications, including those a snooze held back, and counts the unread ones. `⌘⌥Y` (*Jump to latest unread*) opens the terminal behind the newest one, in any project. Kept until you reload the page.
- **Drop files, paste images** — drop a file on a terminal, or paste a screenshot into it, and its quoted path is typed there; Enter is never pressed for you. Works from the file tree, the find results and your desktop. Files from the desktop are copied to `~/.termdeck/drops/` (25 MB per file) and deleted when you close the terminal, or after 7 days.
- **Events from your own scripts** — inside a termdeck terminal, `termdeck ask "Deploy?"` waits for your Approve / Deny, `termdeck notify "Tests failed"` alerts you and `termdeck status --label PROJ-123` labels the window. A script can act only for its own terminal, and an allow-rule never answers a question. [How to use it](https://github.com/kiril6/termdeck/blob/master/docs/agent-hooks.md#events-from-your-own-scripts).
- **Git branch in every window** — the footer and the Live overview show the branch of the folder the shell is in, with a `*` for uncommitted changes. It never runs anything a repository's own config asks for. Not on Windows.
- **Instant folder badge (optional)** — a small zsh, bash or fish snippet makes the folder in the footer follow `cd` at once instead of within about 1.5 s. [Get the snippet](https://github.com/kiril6/termdeck/blob/master/docs/shell-integration.md).
- **Changed: desktop notifications** — the browser's permission is no longer requested on your first click. termdeck offers it once, when there is something to tell you; ⌘K → *Enable desktop notifications* asks any time.
- **Changed: lighter resizing and Live overview** — dragging or resizing a window refits its terminal once per frame, and the overview stops refreshing while the browser tab is hidden.
- **Fixed: privacy shield from a script** did nothing in terminals that run in tmux (the default where tmux is installed). Use the new command, `printf '\ePtmux;\e\e]7777;shield\a\e\\'`; inside tmux it needs tmux 3.3 or newer.
- **Fixed: secrets in the window footer** — known secret shapes in the last command (`export API_KEY=…`) show as `[REDACTED]`. Pattern based: a best effort, not a guarantee.
- **Fixed: agent queue** — an agent's question card keeps the keyboard focus and cursor position when the queue updates, and a click on its text no longer jumps to the terminal.
- **Fixed: file viewer and tree** — a slow answer for an earlier file, diff or folder no longer replaces the one you opened last.
- **Fixed: toasts** — *Still working* no longer appears for closed tabs, agents or full-screen programs such as vim, and an identical toast replaces the one on screen instead of stacking.
- **Fixed: page load** — terminals open only once every script has loaded, so early output no longer causes an error on a slow load.
- **Fixed: smaller things** — token totals follow a window moved to another project, an interrupted drag no longer leaves a window stuck to the pointer, the games run at the same speed on 120 Hz screens, and GPU rendering recovers after a failed start.

## 1.35.1
- **Fixed: privacy shield** now also covers agent question cards, the queue's risk and overlap-warning lines and your AI CLI preset commands in the palette. A shielded tab or project also hides that tab's queue and recent-approval text.
- **Fixed: restoring a layout** from a bigger screen brings off-screen windows back into view. Damaged saved state no longer breaks startup (a toast says so and a copy is kept), and a damaged named layout is refused without closing any window, and no longer breaks the layout list.
- **Fixed: terminals no longer stall** while the file tree lists or searches a large folder, or while a restored layout reconnects to its tmux sessions.
- **Fixed: Safari / WebKit** no longer gets a 401 for the app manifest.

## 1.35.0
- **Secrets are redacted on the way out** — known secret shapes (API keys, GitHub / AWS / Slack / npm tokens, JWTs, private keys, `Authorization:` headers, `user:pass@` URLs and `NAME_TOKEN=value` lines) become `[REDACTED]` in *Save output*, session logs (`TD_LOG_DIR`), the approval audit log and the phone webhook detail. *Save output* says when it redacted something, and a separate *Save output (unredacted)…* keeps the raw text. `TD_REDACT=0` turns it off on the server. Pattern based: a best effort, not a guarantee.
- **Several approval requests per terminal** — parallel sub-agents ask for permission at the same time. termdeck now holds up to 5 requests per terminal instead of letting the newest replace the older ones; the queue row shows *1 of N waiting* with ‹ › to step through them, and Approve / Deny / an answer applies to the one shown. A sub-agent's own events release only its own request. A 6th request is not held: the CLI shows its own prompt.
- **Kill orphaned tmux sessions** — ⌘K → *Kill orphaned tmux sessions…* lists termdeck's tmux sessions that no window owns (and nothing is attached to) and ends the ones you confirm. Closing a window whose connection was down now also ends its tmux session instead of leaving the shell running unseen.
- **Fixed: ⟳ Restart and waking the laptop** no longer mark a live shell dead ("opened on another device"): each tab keeps one socket, and a restart only touches tabs that actually ended.
- **Fixed: Send to agent** now cleans the whole message, including the file path header, so a file named with a bracketed-paste escape can no longer run commands in the target shell.
- **Fixed: opening a named pipe (FIFO) from the file tree** no longer freezes the server; only regular files are read.
- **Gemini CLI hooks verified** — prompt, tool and stop events were captured from a real Gemini CLI 0.63.0 turn and are replayed in CI; the resume flags of Codex, Gemini, Copilot and Antigravity were checked too. Gemini's interactive notification event is still unverified.

## 1.34.0
- **Snooze notifications** — ⌘K → *Snooze notifications* for 30 min, 1 h or until you turn them back on. While snoozed, the *Done*, *Waiting on you*, *Needs approval* and *Still working* toasts, native notifications and the phone webhook (`TD_NOTIFY_URL`) pause. The agent queue, dots and LEDs keep working, and approvals are still held. A struck bell in the header shows the time left; click it to resume. Ending the snooze shows what you missed. It survives a reload.

## 1.33.0
- **Answer agent questions and approve plans from the queue** — when Claude Code asks you a question (`AskUserQuestion`) or proposes a plan (`ExitPlanMode`), the agent queue shows a card instead of a plain Approve/Deny. A question card steps through the questions one at a time, with options as buttons (checkboxes when several may be picked), an *Other…* field for a typed answer, keys **1–9** to pick and **Enter** to continue, and *Skip*. A plan row has *Review plan* (opens it in the Markdown viewer), *Approve* and *Keep planning* (the agent stays in plan mode). Needs the termdeck hooks installed (`termdeck hooks install`); Codex, Copilot and Gemini are unchanged. A plain Approve or an allow-rule never answers a question or a plan, and the audit log records the chosen option, never typed text.
- **Clickable links** — OSC 8 hyperlinks printed by tools (`ls --hyperlink`, `gcc`, `gh` and others) open in a new tab on click. Only `http`, `https` and `mailto` links are followed.

## 1.32.0
- **Privacy shield** — for screen sharing and streaming. `⌘⌥X` (or the top bar's *Privacy* button) covers every terminal, file view and the file tree with a plain panel, a strong blur or Matrix rain, and can blur window names, paths and commands too, tooltips included. Shield one tab or a whole project instead, or let it switch on after 2, 5 or 10 idle minutes. A script can cover its own pane with `printf '\e]7777;shield\a'`. It's a visual cover, not security.
- **Working effect** (off by default) — Matrix rain behind the text, a blur or a cover over a terminal while its agent works. *Cover this tab now* hides any tab, a long build in a plain shell for example, until you press a key.
- **Matrix rain background** (off by default) — falling characters behind the windows that speed up while agents work and calm down when one waits for you. Pixel pets come out on it when you're idle. Everything in *Privacy & effects…* costs nothing while it's off.
- **`termdeck update`** — checks npm for the latest release, installs it and restarts the start-at-login service in place, keeping its port and host. `--check` only reports, `--dry-run` shows the commands, `--yes` skips the question. It works for global npm installs; other installs get the command to run. The README's *Updating* section now also covers the installed app.
- **Reorder and rename project tabs** — hover a project tab for a **‹** arrow that moves it left, or right-click it for *Rename*, *Move left*, *Move right* and *Delete project*. The order is saved with the layout.
- **The review view keeps the last Run check result** — reopening *Review agent changes…* shows the last ✓ or ✗ for that worktree. Once the agent has changed more, the result turns grey and says the changes differ now. Nothing runs again on its own.
- **Mini-games remember your best score** — Dino and Snake each keep a best score in this browser; the corner reads `score N · best M`, and beating it ends the round with *New best!*
- **Logo easter eggs** — hover the TermDeck logo for a soft glow, click it for a neon flash, double-click it and the two squares orbit each other.
- **Fixed: AltGr and Ctrl+Alt shortcuts on Windows and Linux** — AltGr characters such as `{` or `ź` no longer trigger termdeck shortcuts, and the `Ctrl+Alt` shortcuts (*New terminal*, *Play game*, …) now work while a terminal has focus.
- **Fixed: stray characters after a reload** — text like `1;2c0;276;0c` no longer appears at the shell prompt after reloading the page.
- **Fixed: pets on resize** — the pixel pets stay on the floor when the window is resized or maximized, instead of floating up or piling at the edge.
- **Fixed: the first-run tour** no longer comes back if you reload or close the tab halfway through it.
- **Fixed: a broken saved snippet, SSH host or AI preset** (from a hand-edited settings file, say) no longer breaks the ⌘K palette; it's skipped.
- **Fixed: the Run check button** now looks like the app's other buttons instead of a white browser button.
- **Security:** body-parser 2.4.0 for [GHSA-27r3-jxmh-p828](https://github.com/advisories/GHSA-27r3-jxmh-p828); Express 5.3.0.

## 1.31.0
- **Run your check from the review view** — *Review agent changes…* now has a *Run check…* button. It runs the same command as *Finish agent task*'s *Check before landing* (for example `npm test`, remembered per repo) in the agent's worktree and shows ✓ or ✗ plus the last lines of output next to the diff, so you see whether the work passes before you land it. Nothing is merged. While it runs the button becomes *Cancel*, which stops the command and everything it started. The command is only ever what you typed, never read from the repo, and it runs code from the branch.
- **Risky files are flagged in the review** — a *Review closely* block above the file list names changed files that run code, carry secrets or pin what gets installed: lockfiles, `package.json` and other dependency manifests, CI config, git hooks, `.env*`, keys and `.npmrc`, Dockerfile and Makefile. It matches file paths only and blocks nothing; it points at where to look first.

## 1.30.0
- **A warning when termdeck starts on a different port** — when port 3000 is busy, termdeck moves to the next free port. That is a different browser address, so the windows, projects and themes you saved on the old one don't show, and it looked like they were lost. termdeck now remembers the port it ran on last time. When it starts somewhere else (3000 busy, or back on 3000 after a run on 3001), the console and the app say where your workspace is and how to get it back: restart termdeck on that port (`PORT=3001`), or use ⌘K → *Export settings…* / *Import settings…*. Click the notice to jump to those commands. There's no notice on a first run or with a pinned `PORT`.

## 1.29.0
- **Install termdeck as a desktop app** — Chrome and Edge show an install icon in the address bar; in Safari use *File → Add to Dock*. termdeck then opens in its own window, without tabs or address bar. Pin a fixed port (`PORT=3000`) so the install keeps one address; if it ever lands on a new one, ⌘K → *Export settings…* / *Import settings…* bring your setup back. There is no offline mode and nothing is cached, so updating is just a reload. Thanks @DYNOSuprovo!

## 1.28.0
- **Find files in the tree** — a *Find files…* box under the directory tree's header searches file and folder names across the whole project root, not just the folders you have expanded. Press `/` to jump to it, `Esc` to clear, `Enter` to open the first match. A file opens in the viewer; a folder re-roots the tree there. `node_modules` and `.git` are skipped, dotfiles follow *Show hidden files*, and results stop at 200 with a note.

## 1.27.0
- **Pick the repository for a new agent task** — *New agent task…* now has a *Repository* field, so it works on a fresh start too. Before, it used the folder of the current project and stopped with *not a git repository* when that folder (often your home folder) wasn't in a repo. The field suggests your other projects' repos and the last 5 you used, and any path can be typed (`~` works).
- **Projects remember their repo** — each project keeps the repo its last agent task was cut from, saved with the layout, so the next task defaults to it. A task's own project points at the main repo, not its worktree.
- **Errors stay in the dialog** — a missing repo or branch name, a folder that isn't a repo, or a bad or taken branch name now shows inside the dialog, which keeps what you typed, instead of closing behind a notification.
- **Fixed: the page reloading itself when busy** — if the tab was blocked for more than 5 seconds (heavy work, or a background tab the browser throttled), termdeck thought another tab had taken over and reloaded the page. It now reloads only when another tab really took over. Your terminals were never lost (they reattach), but the screen flashed and scroll positions reset.
- **Server framework updated to Express 5** — no change in how termdeck behaves.

## 1.26.0
- **Clearer Live overview (Sessions → Grid)** — the grid now sits on a themed panel, so its buttons and labels are readable on light themes (they were almost invisible there), toggle buttons show a clear hover, tiles show their state as a coloured pill and an *Open ↵* hint on hover, keyboard focus is visible, and a click outside the panel closes it.
- **Start an agent from the empty Sessions list** — when no agents are running, the Sessions popover has a *Start an agent…* button that opens the command palette on its Agents tab (AI CLI presets and *New agent task…*).
- **Export / import settings** — palette → *Export settings…* saves your theme, terminal font, scrollback, snippets, SSH hosts, AI CLI presets and toggles to one file; *Import settings…* loads it in another browser (or after clearing site data). The window layout stays separate (*Save layout as…*).
- **Fixed: a blank page when the browser denies site storage** — with storage blocked for the site, termdeck stopped while starting and showed no windows. It now starts normally (nothing is remembered between visits).
- **Lighter when idle** — the window clocks no longer redraw every window every second: 10 idle windows went from ~3 % to under 1 % of the browser's main thread, and nothing ticks while the tab is in the background.
- **Works on a phone** — on a narrow screen (e.g. over Tailscale) termdeck now fits the screen: one window at a time, full size, switched from the dock, with a compact header. Before, the page was wider than the phone and the window and toolbar were cut off. Small buttons (window controls, tab +, project ×, dock move) are now at least 24 px, easier to hit by touch.
- **Easier to read, on every theme** — secondary text (descriptions, hints, counters) was too faint on 22 of the 24 themes (Nord the worst). Every theme now meets the WCAG AA contrast minimum for UI text, keeping its colours; light themes also get a readable accent where it colours text. Themes can be picked with the keyboard, the command palette works with screen readers, and keyboard focus is always visible. Dialogs keep keyboard focus inside while open and give it back when closed. **Move or resize a window with the keyboard**: ⌘K → *Move or resize window*, then arrows / Shift+arrows, Enter to keep, Esc to undo. Screen readers now hear notifications and can jump between the page's regions.
- **Fixed: Enter on *Cancel* confirmed** — in a confirmation (e.g. *Delete this project?*), tabbing to *Cancel* and pressing Enter ran the action anyway. Enter now does what the focused button says.
- **Fixed: the "could not start a shell" help** — when no shell could start, termdeck failed while writing the setup help, so the window showed a generic error instead. It now shows the errors and the `/debug` link.
- **Terminal library updated to xterm.js 6** — scrolling, the thin scrollbar and window snapping work as before; the scrollbar now fades out when idle and never covers the last text column. **Option/Alt+←/→ still jumps a word** (xterm.js 6 stopped doing this itself, so termdeck now does). In find, the current match shows in the selection colour.
- **Fixed: keystrokes jumping back into a terminal** — opening the command palette (or a dialog) right as a window took focus could close it again and send what you typed, including Enter, to the shell. A late focus no longer takes over when focus has moved elsewhere.
- **`localhost` and `127.0.0.1` are one address** — opening termdeck as `localhost` now takes you to `127.0.0.1`, so you sign in once for both and the "already open in another tab" check works across them.
- **Content Security Policy** — the app page now tells the browser to run scripts only from termdeck itself (plus its own small startup script, by hash), connect only back to termdeck, and never load plugins. If a bug ever let text be injected into the page as HTML, it could not run code from it.
- **Sturdier server** — a malformed message from a browser tab could stop the whole server, and without tmux every shell with it. Bad messages are now ignored and logged, a failing request answers with a plain error (no stack trace or server paths), and the shells keep running.
- **Needs Node.js 20 or newer** — on Linux it already did (the terminal library termdeck installs there requires Node 20); the stated minimum now says so, and CI tests Node 20, 22 and 24 on Linux, plus macOS and (best-effort) Windows. Firefox and Safari's engine (WebKit) are now tested alongside Chrome.
- **`termdeck uninstall`** — removes agent hooks, start-at-login, termdeck's tmux sessions and `~/.termdeck` in one step, after showing exactly what it will do (`--dry-run` to preview). Your settings backups and logs are kept and listed.
- **Fewer settings backups** — `termdeck hooks install/uninstall` keeps the newest 3 backups per settings file instead of all of them (they are full copies and may hold API keys).
- **Bounded audit log** — `TD_LOG_DIR/approvals.jsonl` rotates at 10 MB, keeping one previous file. The tmux "don't ask again" flag now lives in `~/.termdeck` (moved automatically).
- **Two servers starting together sign you in the same way** — servers started at the same moment on a fresh home folder could end up with different access secrets, so one of them rejected your browser. They now always agree on one.
- **Clear warning when the layout can't be saved** — if the browser refuses to store it (storage full, or blocked in a private window), a toast says so once instead of losing the layout silently on reload. Toggling *Follow*, *Show hidden files* or pixel pets no longer fails there.
- **Git calls time out** — local git commands behind the agent-worktree features give up after 60 s with a clear error instead of hanging on a held lock.
- **Smaller npm package** — ships only the files termdeck runs (19 instead of 56; no tests or fixtures). Install with `npx @kiril6/termdeck` or `npm i -g @kiril6/termdeck`; the docs no longer suggest `npx github:…`, which runs unreleased code.
- **Emoji and wide characters line up** — terminals now use Unicode 11 character widths, so emoji and CJK take two cells as shells and terminal apps expect (lines with emoji no longer drift). Under the hood xterm.js moved from the deprecated `xterm` packages to `@xterm/*` 5.5.
- **Restarts wait for the port** — with a fixed port (as `termdeck autostart` uses), a new server waits up to 5 s for the old one to let go of it instead of exiting with *Port in use*. Starting a second server while another one is running now says so on start.
- **Two servers, one home folder** — saved layouts and *Always allow* rules no longer get lost when two termdeck servers run at once (for example on two ports); each sees the other's changes without a restart. A `layouts.json` or `approval-rules.json` that can't be read is now kept as `<file>.corrupt-<time>` instead of being silently replaced with an empty one.
- **One live screen per terminal** — opening a terminal on another device (or browser) now moves it there; the old screen says *opened on another device* and stops sending keystrokes, instead of freezing while still typing into the shell. Click ⟳ on it to take it back.
- **Phone alerts leave out the command by default** — `TD_NOTIFY_URL` messages no longer include the command or file path unless you set `TD_NOTIFY_DETAIL=1`, since the message goes to a third-party service and commands can hold secrets. `TD_NOTIFY_DETAIL=0` still works and is now the default.
- **Clearer about agent trust** — *Send to agent* now labels the excerpt as quoted content (data, not instructions), since a file or terminal output can hold text written to steer an agent. *Finish agent task* says that landing runs code from the branch (the check command, and git hooks on merge or push).
- **Lighter with many tmux sessions** — following each terminal's folder used to start one `tmux` process per session every 1.5 s (about 40 a second at 64 terminals), even with no browser open. It is now one call for all of them: 20 idle sessions went from 13 tmux calls a second to under 1.
- **Fixed: closing a terminal could end a different one** — tmux finds a session by the start of its name when the exact name is gone, so ending a shell that had already exited could, rarely, end another terminal's shell. termdeck now always names its sessions exactly, and refuses malformed terminal ids instead of rewriting them.
- **Remote access over https** — behind an https proxy on an allowed host (e.g. `tailscale serve`), the sign-in cookie is now marked *Secure*, so the browser never sends it over plain http.
- **Fixed: terminals stuck on the slow renderer with many windows open** — browsers allow about 16 WebGL contexts per page, and every terminal took one, so past 16 the oldest terminals fell back to the slower DOM renderer for good, even when they were the only ones on screen. Now only terminals on screen use WebGL (up to 12), hidden ones hand theirs over, and a terminal that loses its context (e.g. after sleep) gets it back. Closed tabs are also freed from memory sooner.
- **Steadier under heavy output** — output is sent in small batches (about a third of the server CPU when a command prints a lot), and a browser tab that can't keep up — asleep, stalled or slow — no longer makes the server's memory grow without limit; when it catches up, its screen is refreshed from the replay buffer.
- **Hardened API** — one cross-site check covers every API route; *Reveal*, *Open in default app* and *Open in editor* now use POST; responses forbid framing by other sites and send no referrer.
- **Stricter "Always allow" rules** — a *starting with* rule now covers the command's first two words followed by plain words only (for example `npm test src/a.test.js`). Options, `name=value` and paths outside the project need a click or an exact rule, because many tools take options that run or write arbitrary things. Existing rules keep working with the stricter match. The deny-list also catches any command that touches shell startup files (`.bashrc`, `.zshrc`, `.profile`…).
- **Sign in once per browser** — termdeck now only answers browsers that hold its access cookie, so other programs on your computer (another user account, or an agent running inside termdeck) can no longer type into your terminals or click Approve for you. Nothing changes in the normal flow: the tab termdeck opens on start is already signed in, and the cookie survives restarts. A different browser shows a short page — run `termdeck open` once.
- **`termdeck open`** — opens the running dashboard in your browser, signed in (`--no-open` prints the link).
- **Agent hooks** use a per-terminal credential (`TD_HOOK_AUTH`) instead of the access token, which no longer appears in any terminal's environment or in `~/.termdeck/server.json`. Shells started before this update still show agent state; open a new terminal to get Approve / Deny from the queue there.
- **Safer rendering** — rendered Markdown in the file viewer and command-palette labels now escape every character that could be read as markup.
- **Faster with heavy output** — the server keeps each shell's replay buffer far more cheaply, so a command printing a lot (builds, logs, `cat` of a big file) no longer slows the other terminals. Reload still replays the last `TD_BUFFER` of output, as before.

### Upgrade notes
- **Node.js 20 or newer** is required.
- Nothing to do by hand: the tmux "don't ask again" flag moves into `~/.termdeck`, and five browser-storage keys get their new names (`td-tour-done` → `td.tourDone.v1`, and the same for the tree, palette-recent and overview settings) the first time 1.26 loads.
- `~/.termdeck/layouts.json` and `approval-rules.json` now carry a format version. A file written by a newer termdeck is still read, but this version will not change it — update termdeck instead of losing what the newer one saved.

## 1.25.1
- **Sessions button** — back to the robot icon (the grid icon clashed with *Tile*); the palette's *Live overview* entry gets its own monitor icon.
- **Live overview is sorted by urgency** — needs approval, waiting, working, running, idle, exited — with a teal border for working / running tiles, and a new **All | Active** filter that hides idle sessions. It defaults to Active while anything is running and to All otherwise; your pick is remembered.

## 1.25.0
- **Port globe** — a detected dev-server port now shows as a globe icon in the window footer, left of the snippet icon (it replaces the `:PORT` badge). Click opens `http://localhost:PORT` in a new tab; right-click offers *Open*, *Copy URL* and *Stop server*, which sends SIGTERM to the listener, only if it belongs to that terminal (macOS / Linux).
- **Palette search ranks by relevance** — word-start matches come first, and presets sort after real commands.
- **Sessions overview** — the active *Queue / Grid* toggle is now clearly visible, and the backdrop is blurred so the windows behind it no longer show through.
- Styled the *Restore layout* picker rows and delete button (they were unstyled).

## 1.24.0
- **Named layouts** — palette → *Save layout as…* names the whole workspace (projects, windows, tabs, folders) and *Restore layout…* brings it back, with a **×** to delete. Saved in `~/.termdeck/layouts.json` (browser storage in the demo). Restoring asks first, starts new shells in the saved folders and never relaunches agents.

## 1.23.1
- **Palette categories regrouped** — *Settings* now holds only real preferences (theme, terminal font, scrollback); keyboard shortcuts and the tour moved to a new *Help* chip, the game and pixel pets to *Fun*, the usage / agent-order resets to *Agents* and the directory-tree toggle to *Layout*.
- The "Take the tour" hints no longer claim a fixed number of steps.

## 1.23.0
- **Media & CSV preview** — the file viewer now shows images (png, jpg, gif, webp, avif, bmp, ico, svg), PDF, audio and video in place, and CSV / TSV as a table with a Raw toggle. Nothing to install. Binaries it can't preview offer *Reveal* and *Open in default app* (never for executables).
- **Terminal font** — palette → *Terminal font…* sets the family and size for every terminal, live; the dialog explains using a Nerd Font for prompt glyphs.
- The first-run tour gains a *Directory tree* step (⋯ menu: Follow, hidden files, project root, resize).
- The dock chip's *Move to project* button is disabled while there is only one project; icon buttons such as **+** now show their tooltip.

## 1.22.0
- **Follow focused terminal** (tree ⋯ menu) — focusing a window reveals its live working directory in the tree: ancestors expand, the folder is centered and pulses. It re-roots to your home folder when the terminal is outside the project root, and turning it off collapses what it opened.
- **Tree header** — slim header with an always-visible ↑ up-one-level button, ↻ refresh (spins once as feedback) and a ⋯ menu for Follow, Show hidden files, Back to project root and Pin as project root.
- **Resizable tree** — drag its right edge (double-click resets); the width resets each time it opens. Long breadcrumbs fade on the left and show the full path on hover.
- Refreshing or re-clicking a window no longer flashes the tree; loading / empty / error states use monochrome icons; the tree "+" now has a tooltip.
- The product header now reads **TermDeck**.

## 1.21.0
- **Antigravity** (`agy`, Google's successor to Gemini CLI for personal accounts) is now a built-in agent under *More agents*, with prompt pre-fill and resume.
- Docs spell out exactly which Gemini CLI hook events are verified (settings format and session events on 0.62.0).

## 1.20.0
- **GitHub Copilot CLI hooks** — `termdeck hooks install --agent copilot` gives Copilot tabs exact working / waiting / needs-approval state, Approve / Deny from the queue and phone alerts. Verified against Copilot CLI 1.0.93.

## 1.19.0
- **Live overview** — palette or toolbar button: a read-only tile per session across all projects with its latest output and state; click a tile to jump to it.
- **What's new and updates** — the version shows in the footer and Help, Help lists this changelog offline, a one-time toast appears after an upgrade, and *Check for updates* asks npm only when you click.
- The toolbar collapses into the ⋯ menu below 1260px (was 1200px) to fit the new button.

## 1.18.0
- **Phone notifications** — set `TD_NOTIFY_URL` (ntfy-ready) to get a push when an agent needs approval.
- **Layout presets** — 1×1, 2×1, 1×2, 2×2 and 3×2 in the palette; `Alt+1–9` jumps to the Nth window.
- **Footer badges** — each window shows its last command and any detected localhost port.

## 1.17.0
- **Pre-merge check and task cycle time** when finishing an agent task.
- **Fix** — zsh/bash prompts are detected, so finished commands stop the long-run timer.

## 1.16.0
- **Approve / Deny** agent permission prompts from the queue, with opt-in allow-rules and a hard deny-list.
- **Resume** agent sessions after a reboot or dead shell.
- **Token totals** per tab and project; **send a selection** to an agent terminal; desktop right-click menu.

## 1.15.0
- **Finish agent task** — merge or open a PR, then clean up the worktree.
- **Fix** — a restarted tab keeps its slot.

## 1.14.0
- Clickable shell badge: open a new tab or restart (guarded).

## 1.13.0
- Per-terminal shell selection; new shortcuts listed in Help.

## 1.12.0
- **First-run tour**; more built-in agents behind a *More* row, ranked by use.

## 1.11.0
- Open in editor, palette categories and a clear button, longer actionable toasts.

## 1.10.0
- **Conflict radar** — warns when two agents' worktrees change the same file.
- Agent hooks survive a server restart on another port.

Older releases: https://github.com/kiril6/termdeck/releases
