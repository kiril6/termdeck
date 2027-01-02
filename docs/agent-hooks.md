# Agent hooks — exact agent state in the queue

Out of the box termdeck guesses agent state from terminal output (idle for ~8s = waiting, a regex for
permission prompts). Agent CLIs can report it exactly through **hooks**. Wire them to termdeck's helper
and the agent queue shows real *working / waiting / needs approval* with the current tool and file —
instantly, no idle wait.

Every terminal termdeck spawns has these environment variables:

| Variable | Meaning |
|---|---|
| `TD_ID` | this terminal's id (tells termdeck which window an event belongs to) |
| `TD_URL` | where to POST events (the running server) |
| `TD_HOOK` | absolute path of the helper, `scripts/td-hook.js` |
| `TD_HOOK_AUTH` | this terminal's event credential: sent as the `X-TD-Hook-Auth` header, it lets a hook or a script report events **for this terminal only** (it can't open a terminal, answer an approval or create a rule). Survives server restarts. |

An event without a valid `TD_HOOK_AUTH` (e.g. from a shell started before it existed) is **display only**: the queue still
shows working / waiting / needs approval, but it is never held for Approve / Deny — the CLI shows its own prompt.

The helper is **safe to leave installed**: outside termdeck (no `TD_ID`) it does nothing, it prints
nothing, never blocks the agent for more than ~2s, and always exits 0 — with one deliberate exception: a
`PermissionRequest` (Claude Code, Codex) is held until you click **Approve / Deny** on the agent-queue row, then the
helper prints that decision. No click means no output and the CLI asks as usual (after 120s, when you type in the
terminal, or when no browser is attached). termdeck never answers a prompt unless you click — or you opted in to a scoped
allow-rule (*Always allow…* on an approval row; off by default; never for deny-listed commands; every firing is logged and toasted).

### Questions and plans (Claude Code)

Claude Code sends two things through the same `PermissionRequest` hook that are not yes/no permissions: `AskUserQuestion`
(a question with options) and `ExitPlanMode` (a plan to approve). termdeck shows them as cards in the agent queue instead of
Approve / Deny:

- **A question** is answered by merging `answers` (`{ "<question text>": "<option label>" }`, several picks joined with `", "`, a typed
  answer as plain text) into the CLI's own `tool_input` and returning it as `updatedInput`. A plain Approve never answers a question.
- **A plan** is approved by returning its own `tool_input` as `updatedInput` (the agent then continues in *accept edits* mode), or
  denied with a message so the agent stays in plan mode.
- Same rules as Approve / Deny: nothing is typed into the terminal, no click means no decision, and an allow-rule never answers
  a question or a plan. The audit log records the chosen option, never typed text. Codex, Copilot and Gemini: not supported.
- **Several requests at once.** Parallel sub-agents ask at the same time (the main agent's own requests come one at a time; checked on real Claude Code). termdeck holds up to 5 per terminal, shows *1 of N* in the queue row and answers each on its own click. A sub-agent's event (the hook's `agent_id`) releases only that sub-agent's request. A 6th request is not held: the CLI shows its own prompt.

Verified on Claude Code 2.1.296 (single and multi-select questions, plan approve, plan deny).

## Verified against the real CLIs

Payloads were captured from real sessions and are replayed through the helper in CI
(`scripts/fixtures/hooks/`, `node scripts/check-hooks.js`), so a CLI changing its hook format fails the build.

| CLI | Version tested | Status |
|---|---|---|
| Claude Code | 2.1.296, sub-agents 2.1.358 | ✅ every event in the snippet; `"$TD_HOOK"` expands; silent and error-free outside termdeck |
| Codex | codex-cli 0.160.0 | ✅ with one setting (below): all events incl. approval; `apply_patch` files are read from the patch text (it arrives in `tool_input.command`). No `Notification` hook exists |
| GitHub Copilot CLI | 1.0.93 | ✅ every event in the snippet, incl. Approve / Deny (decision verified: allowed and blocked a real command). `PermissionRequest` arrives camelCase without `hook_event_name`; only a top-level `{"behavior":…}` answer is honoured |
| Gemini CLI | 0.63.0 | ✅ `BeforeAgent`, `BeforeTool`, `AfterTool` and `AfterAgent` captured from a real model turn (`gemini -p`, API-key login) and replayed in CI (`scripts/fixtures/hooks/gemini/`). The shell tool is named `run_shell_command`. ⚠️ `Notification` (interactive TUI only) is **not verified**. `SessionStart` / `SessionEnd` fire but are ignored. Project-level hooks load only in a trusted folder; the personal Google sign-in is rejected by the CLI (use an API key, Vertex or Workspace login) |

**Things the real CLIs taught us** (all fixed here):
- A bare `node "$TD_HOOK" …` **fails outside termdeck** — `$TD_HOOK` is empty, `node ""` runs node on stdin and the hook
  exits 1 with a SyntaxError on every event. The snippets below guard it (`[ -z "$TD_HOOK" ] || node …`), and
  `termdeck hooks install` upgrades older entries in place.
- **Copilot CLI's permission hook is different** from the other events: camelCase fields (`toolName`, `toolInput`, `sessionId`), no `hook_event_name`, and its answer must be top-level `{"behavior":"allow|deny"}` — the Claude-style `hookSpecificOutput` wrapper is silently ignored (the command then falls through to Copilot's normal prompt). The helper handles both; `check-hooks.js` pins them.
- **Codex hooks run with a reduced environment**: `TD_ID`/`TD_URL`/`TD_HOOK` arrive empty unless
  `~/.codex/config.toml` has `[shell_environment_policy] inherit = "all"`. (Codex's default excludes variables whose
  names contain `KEY`/`SECRET`/`TOKEN`; `TD_HOOK_AUTH` is named to pass that filter.)

Notes from the captures: Claude Code fires `PermissionRequest` and `Notification` (`notification_type: "permission_prompt"`) only
in **interactive** sessions — `claude -p` denies instead of asking, so no approval state there.

**Token usage (#85):** no hook payload carries it, but Claude Code and Codex give a `transcript_path` (JSONL) and the
helper reads it on `stop` (silent, ≤ 48 MB, ~50 ms), sending `tokens` and `cacheTokens` — as **recorded by the agent**,
never estimated, and **no dollar figure** (neither transcript has one; termdeck ships no price table).
- `tokens` = new input + cache writes + output; `cacheTokens` = cache reads, shown separately because they are ~98 % of
  the volume (measured: 18.6 M cache reads vs 0.33 M real tokens in one session) and are repeats.
- **Claude Code** repeats one message once per streamed block in the transcript; a naive sum **double-counts (~2×)**, so
  the helper sums per message id. `scripts/check-usage.js` pins this in CI.
- **Claude Code sub-agents** each have a transcript of their own, `<transcript without .jsonl>/subagents/agent-<id>.jsonl`. They are summed
  the same way into `subTokens` and `subCacheTokens`, so `tokens` stays the main conversation (48 MB for all of them together; over it, or
  unreadable, the two are left out). `0` means there were none. Checked against the per-model usage of `claude -p --output-format json`.
- **Codex** `token_count` is cumulative: the helper takes the last one (input − cached input + output).
- **Copilot CLI / Gemini CLI**: not read, show nothing. (Gemini records per-message counts as `tokens: {input, output, cached, …}` in its session `.jsonl` transcript — not read yet.) Unreadable / missing / oversized transcripts show nothing (never a `0`).

## Quick setup

```bash
termdeck hooks install --dry-run     # preview: shows only the entries it would add
termdeck hooks install               # asks, backs up, then merges   (--yes to skip the question)
termdeck hooks uninstall             # removes only termdeck's entries
```

It detects Claude Code, Gemini CLI, Codex and GitHub Copilot CLI (`--agent claude|gemini|codex|copilot|all`), **merges** into their existing
config without touching your other hooks or settings, is idempotent, writes a timestamped
`<file>.termdeck-bak-…` backup first (keeping the newest 3), and refuses (changing nothing) on a file it can't parse. Prefer to edit by
hand? The snippets below are exactly what it writes.

> Shells that were already running when you upgraded don't have `TD_ID`; open a new terminal.
> After a server restart on a different port, tmux-kept shells still hold the old `TD_URL`; the helper then falls back to
> `~/.termdeck/server.json` (current URL; mode 0600), so events still arrive — `TD_HOOK_AUTH` stays valid across restarts.

## Claude Code

`~/.claude/settings.json` (or a project's `.claude/settings.json`):

```json
{
  "hooks": {
    "UserPromptSubmit": [{ "hooks": [{ "type": "command", "command": "[ -z \"$TD_HOOK\" ] || node \"$TD_HOOK\" claude" }] }],
    "PreToolUse":       [{ "hooks": [{ "type": "command", "command": "[ -z \"$TD_HOOK\" ] || node \"$TD_HOOK\" claude" }] }],
    "PostToolUse":      [{ "hooks": [{ "type": "command", "command": "[ -z \"$TD_HOOK\" ] || node \"$TD_HOOK\" claude" }] }],
    "PermissionRequest":[{ "hooks": [{ "type": "command", "command": "[ -z \"$TD_HOOK\" ] || node \"$TD_HOOK\" claude" }] }],
    "Notification":     [{ "hooks": [{ "type": "command", "command": "[ -z \"$TD_HOOK\" ] || node \"$TD_HOOK\" claude" }] }],
    "Stop":             [{ "hooks": [{ "type": "command", "command": "[ -z \"$TD_HOOK\" ] || node \"$TD_HOOK\" claude" }] }],
    "SubagentStop":     [{ "hooks": [{ "type": "command", "command": "[ -z \"$TD_HOOK\" ] || node \"$TD_HOOK\" claude" }] }]
  }
}
```

### Sub-agents

Claude Code runs sub-agents in the background by default: the main agent stops, and is woken again as each one ends. termdeck
follows them, so the tab stays *working* until the last one is done, and shows how many run.

- **Installed the hooks before?** Run `termdeck hooks install` again to add `SubagentStop`. Without it, a finished sub-agent stays
  in the count until the main agent's next stop.
- **Where it comes from:** the result of the `Agent` tool (`status: "async_launched"`) and every tool call or permission request with an `agent_id` add one.
  `SubagentStop` removes it. A tool result never adds one: a sub-agent's last result can arrive after its `SubagentStop`. The main agent's `Stop` carries `background_tasks`, and its `subagent` entries replace the whole list,
  which also catches the ones you stopped by hand (no `SubagentStop` was sent for those). An older Claude Code that
  sends no `background_tasks` shows *waiting* at every stop, as before.
- **Ignored:** a `SubagentStop` with an unknown id. Claude Code also sends it for helper runs of its own, with an empty `agent_type`.
- **Not reported:** whether a sub-agent succeeded.

Checked on Claude Code 2.1.358. Other CLIs: not followed. Codex 0.180.0 and Copilot CLI 1.0.126 have sub-agent hooks according
to their source or help text, but no payload was captured yet. Gemini CLI 0.74.1 has none.

### Loops

A loop sends the same prompt again each time the agent finishes a turn (palette → *Add loop…*). It acts only on hook events that carry
the terminal's own credentials: `stop` from the main agent with no sub-agent left ends a turn, `prompt_submit` confirms that a prompt was taken.
Every agent termdeck has hooks for sends both. Until the first event arrives, *Add loop…* says what to do instead.

- **Let the agent end it.** Tell it to run `termdeck notify "done"` when nothing is left to do: level `done` (the default) ends the loop.
- **It never answers a permission prompt**, and waits while one is open or while there may be unsent text in the terminal.
- **Interrupted a turn?** Escape, denying a prompt in the terminal and a turn that fails (a rate limit) send no `stop`, so the loop holds and
  still says that the agent is working. Send a prompt yourself: the loop goes on when that turn ends. Or press *Stop*.

### Plan limits

Claude Code (Pro, Max and Ultra plans) reports how much of the 5-hour and weekly limits is used, but only to its
[status line](https://code.claude.com/docs/en/statusline) command. To see it in termdeck:

```bash
termdeck hooks install --agent claude --limits --dry-run   # preview
termdeck hooks install --agent claude --limits             # then open a new terminal and start claude
```

This also installs the hooks above if you don't have them yet.

- **Your own status line keeps working.** The command is put around yours in `~/.claude/settings.json`: `td-limits.js` reads
  the same input first and passes it on unchanged. Outside termdeck it does nothing. If you have no status line, Claude Code
  still shows none. `termdeck hooks uninstall` puts your own command back exactly as it was.
- **What is sent:** the two percentages, their reset times, a counter and the name of the config folder, to your own
  termdeck server only. Not the session, the folder you work in, your name or e-mail.
- **One account per config folder.** Two logins kept apart with `CLAUDE_CONFIG_DIR` are listed separately.
- **Nothing shows up?** The numbers arrive with the first answer in a session. They don't exist for API keys. A `statusLine` in a
  project's or a managed settings file replaces yours, and Claude Code runs no status line in a folder you haven't trusted or
  with `disableAllHooks`.
- Not on Windows yet. Codex, Copilot and Gemini are not read yet, nor is Claude's `spend_limit`.

## Gemini CLI

`~/.gemini/settings.json`:

```json
{
  "hooks": {
    "BeforeAgent":  [{ "hooks": [{ "type": "command", "command": "[ -z \"$TD_HOOK\" ] || node \"$TD_HOOK\" gemini" }] }],
    "BeforeTool":   [{ "hooks": [{ "type": "command", "command": "[ -z \"$TD_HOOK\" ] || node \"$TD_HOOK\" gemini" }] }],
    "AfterTool":    [{ "hooks": [{ "type": "command", "command": "[ -z \"$TD_HOOK\" ] || node \"$TD_HOOK\" gemini" }] }],
    "Notification": [{ "hooks": [{ "type": "command", "command": "[ -z \"$TD_HOOK\" ] || node \"$TD_HOOK\" gemini" }] }],
    "AfterAgent":   [{ "hooks": [{ "type": "command", "command": "[ -z \"$TD_HOOK\" ] || node \"$TD_HOOK\" gemini" }] }]
  }
}
```

## Codex

`~/.codex/hooks.json` (Codex asks you to review/trust new hooks the first time), **plus** this in `~/.codex/config.toml`
so the hooks can see `TD_*`:

```toml
[shell_environment_policy]
inherit = "all"
```

```json
{
  "hooks": {
    "UserPromptSubmit":  [{ "hooks": [{ "type": "command", "command": "[ -z \"$TD_HOOK\" ] || node \"$TD_HOOK\" codex" }] }],
    "PreToolUse":        [{ "hooks": [{ "type": "command", "command": "[ -z \"$TD_HOOK\" ] || node \"$TD_HOOK\" codex" }] }],
    "PostToolUse":       [{ "hooks": [{ "type": "command", "command": "[ -z \"$TD_HOOK\" ] || node \"$TD_HOOK\" codex" }] }],
    "PermissionRequest": [{ "hooks": [{ "type": "command", "command": "[ -z \"$TD_HOOK\" ] || node \"$TD_HOOK\" codex" }] }],
    "Stop":              [{ "hooks": [{ "type": "command", "command": "[ -z \"$TD_HOOK\" ] || node \"$TD_HOOK\" codex" }] }]
  }
}
```

## GitHub Copilot CLI

`~/.copilot/hooks/termdeck.json` — a file of its own, so removing it (or `termdeck hooks uninstall`) is clean. Copilot loads every `*.json` in that folder. The `PermissionRequest` entry needs a timeout above termdeck's ~125 s approval hold:

```json
{
  "version": 1,
  "hooks": {
    "UserPromptSubmit": [
      {
        "type": "command",
        "bash": "[ -z \"$TD_HOOK\" ] || node \"$TD_HOOK\" copilot",
        "powershell": "if ($env:TD_HOOK) { node $env:TD_HOOK copilot }",
        "timeoutSec": 5
      }
    ],
    "PreToolUse": [
      {
        "type": "command",
        "bash": "[ -z \"$TD_HOOK\" ] || node \"$TD_HOOK\" copilot",
        "powershell": "if ($env:TD_HOOK) { node $env:TD_HOOK copilot }",
        "timeoutSec": 5
      }
    ],
    "PostToolUse": [
      {
        "type": "command",
        "bash": "[ -z \"$TD_HOOK\" ] || node \"$TD_HOOK\" copilot",
        "powershell": "if ($env:TD_HOOK) { node $env:TD_HOOK copilot }",
        "timeoutSec": 5
      }
    ],
    "PermissionRequest": [
      {
        "type": "command",
        "bash": "[ -z \"$TD_HOOK\" ] || node \"$TD_HOOK\" copilot",
        "powershell": "if ($env:TD_HOOK) { node $env:TD_HOOK copilot }",
        "timeoutSec": 130
      }
    ],
    "Notification": [
      {
        "type": "command",
        "bash": "[ -z \"$TD_HOOK\" ] || node \"$TD_HOOK\" copilot",
        "powershell": "if ($env:TD_HOOK) { node $env:TD_HOOK copilot }",
        "timeoutSec": 5
      }
    ],
    "Stop": [
      {
        "type": "command",
        "bash": "[ -z \"$TD_HOOK\" ] || node \"$TD_HOOK\" copilot",
        "powershell": "if ($env:TD_HOOK) { node $env:TD_HOOK copilot }",
        "timeoutSec": 5
      }
    ]
  }
}
```

The CLIs share the same stdin shape (`hook_event_name`, `tool_name`, `tool_input`), so one helper
serves all of them. Other CLIs: any hook that can pipe that JSON into `node "$TD_HOOK" <name>` works, or
POST directly:

```bash
printf 'X-TD-Hook-Auth: %s\n' "$TD_HOOK_AUTH" |
  curl -s -X POST "$TD_URL/api/agent-events" -H 'Content-Type: application/json' -H @- \
  -d "{\"id\":\"$TD_ID\",\"agent\":\"mycli\",\"type\":\"stop\"}"
```

(`-H @-` reads the credential from stdin; in curl's arguments, `ps` would show it to every user.)

## Notifications without hooks

Hooks tell termdeck the most, so use them where you can. A program without them can still reach you: termdeck shows the standard
terminal notifications (`OSC 9`, `OSC 99`, `OSC 777;notify`) as a toast. Agent CLIs don't send them inside termdeck until you
turn them on:

| CLI | Setting | Checked with |
|---|---|---|
| Claude Code | `"preferredNotifChannel": "iterm2"` in `~/.claude/settings.json` (`kitty` and `ghostty` work too) | 2.1.348 |
| Codex | `notification_method = "osc9"` and `notification_condition = "always"` under `[tui]` in `~/.codex/config.toml` | 0.178.0 |
| Gemini CLI | `"general": { "enableNotifications": true }` in `~/.gemini/settings.json` | 0.72.0 |

All three were checked through tmux. Codex needs `always`, because tmux doesn't tell it that you are looking elsewhere.

From a script, `termdeck notify` (below) is simpler. To send the sequence itself, wrap it for tmux; this form works with and without tmux:

```bash
sleep 3; printf '\033Ptmux;\033\033]9;Build finished\a\033\134'   # look at another terminal meanwhile
```

- No toast for the terminal you are looking at; *Sessions → History* lists it anyway.
- In a terminal whose agent reports through hooks these are ignored, or you would be told twice.
- One per terminal every 5 seconds. They don't go to the phone webhook.

## Events from your own scripts

A script running in a termdeck terminal can label that terminal, notify you, or ask you for a yes or no. No agent CLI and
no hook setup is needed:

```bash
termdeck status --label "PROJ-123" --phase develop     # shown in the window footer, the agent queue and the Live overview
termdeck status --phase ""                             # clears one part; --clear clears both
termdeck notify --level failed "Tests failed on PROJ-123"   # waiting | failed | done (default: done)

if termdeck ask "Move PROJ-123 to Done?"; then
  ./close-ticket.sh PROJ-123
fi
```

| Exit code | Meaning |
|---|---|
| 0 | done; for `ask`: approved |
| 1 | `ask`: denied |
| 2 | `ask`: no answer (nobody clicked within 120 s, no browser is open, or 5 requests are already waiting) |
| 3 | could not do it: wrong usage, not inside a termdeck terminal, server unreachable or request refused |

So `if termdeck ask …` goes ahead only on a click on **Approve**.

- **`termdeck` not on your PATH** (started with `npx` or from a git clone)? Use `node "$(dirname "$TD_HOOK")/report.js" ask "…"`,
  same arguments.
- **`ask`** lists the terminal in the agent queue with the full question (500 characters at most; a longer one is refused,
  never cut). Typing in the terminal doesn't answer it and a page reload keeps it. `Ctrl+C` in the script withdraws it. An
  allow-rule never answers it, and every question is recorded in the audit log.
- **`status`** holds up to 60 characters each for the label and the phase. They last until you change them, close the
  terminal or restart the server.
- **Phone alerts** (`TD_NOTIFY_URL`): `ask` sends the same alert as an agent's approval. `notify` sends one only if
  `TD_NOTIFY_EVENTS` includes `notify`. Alerts leave out the text unless `TD_NOTIFY_DETAIL=1`, and each kind is sent at most
  once a minute per terminal. See [remote access](remote-access.md#phone-notifications).
- **`notify` with no browser open** reaches only the webhook; the toast is not shown later.
- A script can act only for the terminal it runs in. It never turns a plain shell into an agent tab.

## Event reference

`POST /api/agent-events` — JSON, max 64KB:

| Field | |
|---|---|
| `id` | required — `$TD_ID` |
| `type` | required — `prompt_submit`, `tool_start`, `tool_end`, `permission_request`, `stop`, `error`, `sub_stop` (a sub-agent ended; needs `sub`); from scripts: `status`, `notify`, `ask`; from the status line: `limits` (these four need a valid `X-TD-Hook-Auth`, else 403) |
| `agent`, `tool`, `detail`, `files` | optional display strings (capped; `files` ≤ 10) |
| `sub`, `subType` | the sub-agent an event comes from: its id and type. Leave them out for the main agent |
| `subs`, `launched` | Claude Code only. `type: "stop"`: the sub-agents still running, `[{"id", "type", "desc"}]` (≤ 20). `type: "tool_end"`: one that was just started, same shape |
| `label`, `phase` | `type: "status"`: display strings; an empty one clears it |
| `level`, `message` | `type: "notify"`: `waiting`, `failed` or `done`, and the text |
| `message` | `type: "ask"`: the question. The request stays open and returns `{"decision": "allow"}` or `"deny"`; an empty 204 or `null` means no answer |
| `account`, `windows`, `seq` | `type: "limits"`: the account's config folder; up to 4 of `{"minutes": 300, "used": 62.4, "resetsAt": <epoch seconds>}`; a counter, and the same one again from a terminal is ignored. Never changes the agent's state |
| `tokens`, `cacheTokens`, `subTokens`, `subCacheTokens`, `cost` | optional numbers (the helper sends the token counts on `stop`; `cost` only if an agent supplies one), shown only if present |

`permission_request` → red *needs approval*; `stop`/`error` → amber *waiting* (a `stop` while sub-agents run → *working*); the rest → *working*.
Unknown ids return 404, malformed events 400, more than 30 events/s per terminal 429.
