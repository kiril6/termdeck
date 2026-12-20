# Comparing ways to run coding agents

If you run one agent in one shell, you can skip termdeck. If you run several, start with the decision you make most often. Do you need to answer a permission prompt, review a diff, or reconnect from another device?

Checked 20 December 2026 against the linked documentation. Each tool name links to the source for its row. Other links cover specific details. **Unknown** means the docs checked here didn't establish that behavior. The termdeck rows describe this checkout, which can be ahead of npm.

## Setup

| Tool | Platform | Install | License |
| --- | --- | --- | --- |
| [termdeck](../README.md#known-limits) | Local browser app on macOS, Linux and Windows (best effort) | [Node.js 20+, `npx @kiril6/termdeck`](../README.md#quick-start) | [MIT](../LICENSE) |
| [Claude Squad](https://github.com/smtg-ai/claude-squad) | Terminal. [Builds for macOS, Linux and Windows](https://github.com/smtg-ai/claude-squad/releases/tag/v1.0.20) | Homebrew or manual install. Requires tmux and GitHub CLI | AGPL-3.0 |
| [Conductor](https://www.conductor.build/docs/installation) | macOS desktop app | Download the Mac app | [Conductor customer terms, §2.1](https://www.conductor.build/terms) |
| [Vibe Kanban](https://github.com/BloopAI/vibe-kanban) | [Browser](https://github.com/BloopAI/vibe-kanban/blob/main/docs/getting-started.mdx) on [macOS, Linux and Windows](https://github.com/BloopAI/vibe-kanban/blob/main/docs/troubleshooting.mdx) | `npx vibe-kanban` | [Apache-2.0](https://github.com/BloopAI/vibe-kanban/blob/main/LICENSE) |
| [tmux](https://github.com/tmux/tmux/blob/master/README) + Git | Terminal on macOS, Linux and other Unix systems | Install [tmux](https://github.com/tmux/tmux/wiki/Installing) and [Git](https://git-scm.com/install/) | [tmux ISC](https://github.com/tmux/tmux/blob/master/COPYING), [Git GPLv2](https://github.com/git/git/blob/master/COPYING) |

## Working on a task

| Tool | Agent CLI examples | Worktree per task | Review changes |
| --- | --- | --- | --- |
| [termdeck](../README.md#the-agent-loop) | Claude Code, Codex, Gemini, Rovo CLI, custom presets | *New agent task* creates one | Diff includes committed and uncommitted changes |
| [Claude Squad](https://github.com/smtg-ai/claude-squad) | Claude Code, Codex, Gemini, Aider | One per session | Diff tab in the terminal |
| [Conductor](https://www.conductor.build/docs) | Claude Code, Codex, OpenCode, Antigravity | [One per workspace](https://www.conductor.build/docs/concepts/git-worktrees) | Workspace diff viewer |
| [Vibe Kanban](https://github.com/BloopAI/vibe-kanban) | Claude Code, Codex, Gemini CLI, Copilot | [One per selected repo in a workspace](https://github.com/BloopAI/vibe-kanban/blob/main/docs/getting-started.mdx) | Diff with inline comments for the agent |
| [tmux](https://github.com/tmux/tmux/wiki/Getting-Started) + Git | Run your CLI in a pane | Create one with [`git worktree add`](https://git-scm.com/docs/git-worktree) | Run [`git diff`](https://git-scm.com/docs/git-diff) |

Launching an agent and approving its requests are separate features. For example, termdeck's [Rovo CLI preset](../FEATURES.md#input--productivity) opens an interactive terminal. Enter your prompt there. The queue's [Approve / Deny buttons](../README.md#known-limits) require hooks for Claude Code, Codex or GitHub Copilot CLI.

## Stepping away

| Tool | Approval or waiting alerts | Remote or phone access | What survives a restart? |
| --- | --- | --- | --- |
| [termdeck](../README.md#the-agent-loop) | Agent queue. Without hooks it estimates state from output | [Phone browser over Tailscale Serve or SSH tunnel](../README.md#away-from-your-desk) | [tmux keeps shells alive across a server restart. A machine reboot ends them](../README.md#known-limits) |
| [Claude Squad](https://github.com/smtg-ai/claude-squad) | Unknown | Unknown | Pause and resume are documented. Restart behavior is unknown |
| [Conductor](https://www.conductor.build/changelog/0.103.0-antigravity-in-conductor) | [Tool approval prompts](https://www.conductor.build/docs/reference/security-and-permissions). Separate alerts unknown | Answer agent questions from iOS on a paired Mac | Local agents keep running across app restarts |
| [Vibe Kanban](https://github.com/BloopAI/vibe-kanban/blob/main/docs/workspaces/index.mdx) | *Needs Attention* indicator and optional [sound or browser notifications](https://github.com/BloopAI/vibe-kanban/blob/main/docs/settings/general.mdx) | [Self-hosted server and relay](https://github.com/BloopAI/vibe-kanban/blob/main/docs/remote-access.mdx) | [Workspace files stay on disk](https://github.com/BloopAI/vibe-kanban/blob/main/docs/settings/general.mdx). Running agent status unknown |
| [tmux](https://github.com/tmux/tmux/blob/master/tmux.1) + Git | Window activity or bell alerts | Reattach over SSH | Sessions survive disconnects while the tmux server runs |

Vibe Kanban's [shutdown announcement](https://www.vibekanban.com/blog/shutdown) distinguishes local workspaces, which continue to work, from the hosted services being retired.
