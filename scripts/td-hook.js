#!/usr/bin/env node
// termdeck agent-event hook helper (#40). Wire it into an agent CLI's hooks and it reports the
// agent's lifecycle to the termdeck terminal it runs in:   node "$TD_HOOK" <agent>
// Reads the hook JSON from stdin (Claude Code / Gemini CLI / Codex / Copilot CLI share this shape).
// SAFE TO LEAVE INSTALLED: silent no-op outside termdeck (no TD_ID/TD_URL), never blocks the agent
// (short timeout) and always exits 0 — a hook must not break the agent's turn. The ONE exception (#44):
// a PermissionRequest is held until you click Approve/Deny in termdeck (or ~2 min / you answer in the
// terminal), and only then prints the decision. No click = no output = the CLI's normal prompt.
const fs = require('fs');
const path = require('path');
const { postEvent } = require('./td-post');
const { TD_ID, TD_URL } = process.env;
if (!TD_ID || !TD_URL) process.exit(0);
const WAIT_MS = 125000;                              // just over the server's approval hold (120s)
const ceiling = setTimeout(() => process.exit(0), 2000);   // hard ceiling
ceiling.unref();

const EVENTS = {
  UserPromptSubmit: 'prompt_submit', BeforeAgent: 'prompt_submit',
  PreToolUse: 'tool_start',          BeforeTool: 'tool_start',
  PostToolUse: 'tool_end',           AfterTool: 'tool_end',
  PermissionRequest: 'permission_request',
  Stop: 'stop',                      AfterAgent: 'stop',
  StopFailure: 'error',              PostToolUseFailure: 'error',
  SubagentStop: 'sub_stop',
};

function toEvent(h, agent) {
  if (h.hookName === 'permissionRequest') {          // Copilot CLI: this one event arrives camelCase and without hook_event_name (captured, #139)
    h = { hook_event_name: 'PermissionRequest', session_id: h.sessionId, cwd: h.cwd, tool_name: h.toolName === 'bash' ? 'Bash' : h.toolName, tool_input: h.toolInput };
  }
  let type = EVENTS[h.hook_event_name];
  if (h.hook_event_name === 'Notification' && /permission/i.test(h.notification_type || h.message || '')) type = 'permission_request';
  if (!type || (type === 'sub_stop' && (agent !== 'claude' || typeof h.agent_id !== 'string'))) return null;
  const input = h.tool_input && typeof h.tool_input === 'object' ? h.tool_input : {};
  const file = input.file_path || input.path || input.notebook_path;
  let detail = input.command || input.pattern || input.url || h.message;
  let files = typeof file === 'string' ? [file] : undefined;
  if (h.tool_name === 'apply_patch' && typeof input.command === 'string') {   // Codex: the patch text itself is tool_input.command
    files = [...input.command.matchAll(/^\*\*\* (?:Add|Update|Delete) File: (.+)$/gm)].map((m) => m[1].trim());
    detail = files.length > 1 ? files.length + ' files' : undefined;           // never show the raw patch as the "command"
    if (!files.length) files = undefined;
  }
  // wait: ask the server to hold this request open for a human decision. Only a real PermissionRequest
  // (Claude Code / Codex) can take a decision back — a Gemini Notification can't.
  const ev = { id: TD_ID, agent, type, tool: h.tool_name, detail, files, wait: h.hook_event_name === 'PermissionRequest' };
  // #280: a question or a plan is not a yes/no permission. Hand the server what it needs to show it (it validates and caps);
  // the answer comes back as data and is merged into the CLI's own tool_input below, never typed into the terminal.
  if (ev.wait && agent === 'claude') {
    if (h.tool_name === 'AskUserQuestion' && Array.isArray(input.questions)) ev.ask = { questions: input.questions.slice(0, 5) };
    else if (h.tool_name === 'ExitPlanMode' && typeof input.plan === 'string') ev.ask = { plan: input.plan.slice(0, 15000) };
  }
  if (typeof h.agent_id === 'string') ev.sub = h.agent_id.slice(0, 64);   // set only inside a sub-agent: its events must not settle the main agent's held request (#286)
  if (agent === 'claude') {   // #230: which sub-agents run. The server caps and cleans the text.
    if (ev.sub && typeof h.agent_type === 'string' && h.agent_type) ev.subType = h.agent_type.slice(0, 64);   // without agent_id it names the main agent (`claude --agent`)
    // Not from SubagentStop: its list still holds the one that just ended.
    if (type === 'stop' && Array.isArray(h.background_tasks)) ev.subs = h.background_tasks.filter((t) => t?.type === 'subagent').slice(0, 20).map((t) => ({ id: t.id, type: t.agent_type, desc: t.description }));
    if (type === 'tool_end' && h.tool_name === 'Agent' && h.tool_response?.status === 'async_launched') ev.launched = { id: h.tool_response.agentId, type: input.subagent_type, desc: input.description };
  }
  if (typeof h.session_id === 'string') ev.session = h.session_id.slice(0, 64);   // the CLI's own session id: lets termdeck resume exactly this conversation
  // The full command + cwd let the server match opt-in allow-rules (#44 phase 2). Bash only — never a patch body.
  if (ev.wait && h.tool_name === 'Bash' && typeof input.command === 'string') { ev.command = input.command.slice(0, 4000); if (typeof h.cwd === 'string') ev.cwd = h.cwd.slice(0, 500); }
  return ev;
}

// Token usage as the agent itself recorded it (#85) — read on `stop`, never estimated, no price table.
// "tokens" = new input + cache writes + output; cache READS are reported separately (they dominate the volume
// and are repeats, so counting them as tokens would make every number meaningless).
//  Claude Code: the transcript repeats one message once per streamed block, so sum per message id (last wins) —
//    a naive sum double-counts (measured ~2x). Sub-agents (#230) have a file each and their own counters, so `tokens` stays the main
//    conversation: 0 = there were none, missing = not known (over budget, unreadable).
//  Codex: the last cumulative `token_count` event. Anything unreadable / oversized / unknown CLI → nothing sent.
const MAX_TRANSCRIPT = 48 << 20;
const num = (n) => (Number.isFinite(n) && n > 0 ? n : 0);
function claudeUsage(file, byId, skip) {                       // message id -> usage; skip: ids already counted elsewhere
  for (const line of fs.readFileSync(file, 'utf8').split('\n')) {
    if (!line.includes('"output_tokens"')) continue;            // cheap filter: most lines carry no usage
    let r; try { r = JSON.parse(line); } catch { continue; }
    const u = r.type === 'assistant' && r.message?.usage, id = r.message?.id;
    if (u && typeof id === 'string' && !skip?.has(id)) byId.set(id, u);
  }
  return byId;
}
function claudeSum(byId) {
  let tokens = 0, cacheTokens = 0;
  for (const u of byId.values()) { tokens += num(u.input_tokens) + num(u.cache_creation_input_tokens) + num(u.output_tokens); cacheTokens += num(u.cache_read_input_tokens); }
  return { tokens, cacheTokens };
}
function subUsage(transcript, main) {
  const dir = path.join(transcript.slice(0, -'.jsonl'.length), 'subagents'), byId = new Map();
  try {
    let names; try { names = fs.readdirSync(dir); } catch (e) { if (e.code !== 'ENOENT') throw e; names = []; }
    const files = names.filter((n) => /^agent-.+\.jsonl$/.test(n)).map((n) => path.join(dir, n));
    if (files.reduce((sum, f) => sum + fs.statSync(f).size, 0) > MAX_TRANSCRIPT) return null;   // a budget of their own
    for (const f of files) claudeUsage(f, byId, main);
  } catch { return null; }
  const { tokens, cacheTokens } = claudeSum(byId);
  return { subTokens: tokens, subCacheTokens: cacheTokens };
}
function usageFrom(h, agent) {
  const f = h.transcript_path;
  if (typeof f !== 'string' || !f.endsWith('.jsonl') || (agent !== 'claude' && agent !== 'codex')) return null;
  try {
    const size = fs.statSync(f).size;
    if (size > MAX_TRANSCRIPT) return null;
    if (agent === 'codex') {                                   // cumulative: only the tail is needed
      const len = Math.min(size, 512 << 10), buf = Buffer.alloc(len), fd = fs.openSync(f, 'r');
      try { fs.readSync(fd, buf, 0, len, size - len); } finally { fs.closeSync(fd); }
      const lines = buf.toString('utf8').split('\n');
      for (let i = lines.length - 1; i >= 0; i--) {
        if (!lines[i].includes('"token_count"')) continue;
        let u; try { u = JSON.parse(lines[i]).payload?.info?.total_token_usage; } catch { continue; }
        if (!u) continue;
        const cached = num(u.cached_input_tokens), total = num(u.total_tokens) || num(u.input_tokens) + num(u.output_tokens);
        return total > cached ? { tokens: total - cached, cacheTokens: cached } : null;
      }
      return null;
    }
    const byId = claudeUsage(f, new Map()), main = claudeSum(byId);
    return { ...(main.tokens ? main : {}), ...subUsage(f, byId) };
  } catch { return null; }
}

let raw = '', hookInput = {};   // hookInput: the CLI's own tool_input, echoed back inside updatedInput for questions and plans
process.stdin.setEncoding('utf8');
process.stdin.on('data', (c) => { if (raw.length < 1 << 20) raw += c; });
process.stdin.on('end', () => {
  let ev; try { const h = JSON.parse(raw); if (h.tool_input && typeof h.tool_input === 'object') hookInput = h.tool_input; ev = toEvent(h, process.argv[2] || 'agent'); if (ev && ev.type === 'stop') Object.assign(ev, usageFrom(h, ev.agent)); } catch { ev = null; }
  if (!ev) process.exit(0);
  if (ev.wait) { clearTimeout(ceiling); setTimeout(() => process.exit(0), WAIT_MS).unref(); }
  postEvent(ev, ev.wait ? WAIT_MS : 1500, (r) => {   // no server = no output, the CLI goes on as usual
    if (ev.wait && r?.status === 200) {
      let d, answers; try { const j = JSON.parse(r.body); d = j.decision; answers = j.answers; } catch {}
      if (d === 'allow' || d === 'deny') {
        // Claude Code: a question is answered through updatedInput.answers; a plan is approved by echoing its tool_input (verified on 2.1.296).
        const updatedInput = d !== 'allow' || ev.agent !== 'claude' ? undefined
          : ev.tool === 'AskUserQuestion' && answers && typeof answers === 'object' ? { ...hookInput, answers }
          : ev.tool === 'ExitPlanMode' ? hookInput : undefined;
        const decision = d === 'allow' ? { behavior: 'allow', ...(updatedInput ? { updatedInput } : {}) } : { behavior: 'deny', ...(ev.agent === 'codex' || ev.agent === 'copilot' ? { message: 'Denied from termdeck' } : ev.tool === 'ExitPlanMode' ? { message: 'Plan not approved in termdeck: keep planning.' } : {}) };
        // Copilot CLI only honours the decision at the top level; the Claude-style wrapper is silently ignored (verified on 1.0.93).
        process.stdout.write(JSON.stringify(ev.agent === 'copilot' ? decision : { hookSpecificOutput: { hookEventName: 'PermissionRequest', decision } }));
      }
    }
    process.exit(0);
  });
});
