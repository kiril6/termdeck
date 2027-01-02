// /api/agent-events — structured agent state from CLI hooks (#40), the Approve / Deny queue (#44) with its opt-in
// allow-rules, keep-awake while agents work (#281), and "Stop server" for a port a terminal opened. Returns the routes and the held approvals, which
// sessions.js settles when you type in the terminal or click in the browser.
const express = require('express');
const crypto = require('crypto');
const fs = require('fs');
const os = require('os');
const path = require('path');
const { execFile } = require('child_process');
const access = require('./access');
const { redact } = require('./redact');
const rules = require('./approval-rules');
const { createStore } = require('./json-store');
const { createKeepAwake } = require('./keep-awake');
const { tokenEq } = require('./http-security');
const { gitP } = require('./git-api');
const { send, tmuxTarget, positiveEnvNumber, VALID_ID } = require('./sessions');

const isWindows = process.platform === 'win32';
// Events are UNTRUSTED data: whitelisted fields, length caps, per-terminal rate limit, unknown ids
// ignored (except by keep-awake, #281, and only with that terminal's own hook token). They only ever flow to that
// terminal's own browser socket — nothing here writes to a PTY.
const AGENT_EVT_TYPES = new Set(['prompt_submit', 'tool_start', 'tool_end', 'permission_request', 'stop', 'error', 'sub_stop']);
const MAX_SUBS = 20;                                          // running sub-agents kept per terminal (#230)
// From a script in the terminal (#224, scripts/report.js): label the window, notify, ask for a yes/no. Never agent state.
const SCRIPT_EVT_TYPES = new Set(['status', 'notify', 'ask']);
const NOTIFY_LEVELS = new Set(['waiting', 'failed', 'done']);
const MAX_ACCOUNTS = 20;                                      // plan-limit readings kept, one per account (#282)
const LABEL_MAX = 60, NOTE_MAX = 200, QUESTION_MAX = 500;
const oneLine = (v) => (typeof v === 'string' ? v.replace(/[\p{Cc}\p{Cf}\s]+/gu, ' ').trim() : undefined);   // no control or direction-changing characters
const cap = (v, n) => typeof v === 'string' && v ? v.slice(0, n) : undefined;
const line = (v, n) => cap(oneLine(v), n);
// #230: the sub-agents running in a terminal, for Claude Code only (nothing would remove another CLI's). s.subs: id -> { id,
// type, desc, tool }. A map and not a counter, because events get lost, repeat and overtake each other: each hook is its own process.
const runningSubs = (b) => (b.type === 'stop' && !b.sub && b.agent === 'claude' && Array.isArray(b.subs) ? b.subs : [])
  .map((x) => ({ id: cap(x?.id, 64), type: x?.type, desc: x?.desc })).filter((x) => x.id).slice(0, MAX_SUBS);
function trackSubs(s, b, ev, running) {
  const old = s.subs || new Map(), claude = ev.agent === 'claude';
  // Another conversation or another CLI: whatever ran here before will never report its end.
  const subs = s.subs = new Map(!claude || (ev.session && s.subsOf && ev.session !== s.subsOf) ? [] : old);
  if (ev.session) s.subsOf = ev.session;
  if (!claude) return;
  const put = (id, type, desc, tool) => {
    const was = subs.get(id);
    if (id && (was || subs.size < MAX_SUBS)) subs.set(id, { id, type: line(type, 64) || was?.type, desc: line(desc, 120) || was?.desc, tool });
  };
  if (ev.type === 'sub_stop') subs.delete(ev.sub);
  else if (ev.type === 'stop' && !ev.sub) { subs.clear(); for (const x of running) put(x.id, x.type, x.desc, old.get(x.id)?.tool); }
  else if (ev.sub && (ev.type === 'tool_start' || ev.type === 'permission_request')) put(ev.sub, ev.subType, undefined, line(ev.tool, 64));
  else if (ev.type === 'tool_end' && subs.has(ev.sub)) put(ev.sub, ev.subType);   // never adds one: it can arrive after that sub-agent's own end (seen on 2.1.358)
  const l = ev.type === 'tool_end' && b.launched;                // its own first event may have been faster
  if (l && typeof l === 'object') { const id = cap(l.id, 64); put(id, l.type, l.desc, subs.get(id)?.tool); }
}
// #280: what the queue shows for a question or a plan, rebuilt field by field from the hook's payload. A question's text and
// option labels are the answer keys/values Claude Code matches on, so an over-long one rejects the whole ask (the row then
// stays a plain Approve / Deny) instead of being cut. Free text is capped; it never goes into the audit log.
const fit = (v, n) => (typeof v === 'string' && v && v.length <= n ? v : undefined);
function cleanAsk(a, tool) {
  if (!a || typeof a !== 'object') return undefined;
  if (tool === 'ExitPlanMode') return typeof a.plan === 'string' && a.plan ? { kind: 'plan', plan: a.plan.slice(0, 15000) } : undefined;
  if (tool !== 'AskUserQuestion' || !Array.isArray(a.questions) || !a.questions.length || a.questions.length > 4) return undefined;
  const questions = a.questions.map((q) => ({
    question: fit(q?.question, 500), header: cap(q?.header, 40) || '', multiSelect: q?.multiSelect === true,
    options: Array.isArray(q?.options) && q.options.length <= 8 ? q.options.map((o) => ({ label: fit(o?.label, 200), description: cap(o?.description, 300) || '' })) : [],
  }));
  return questions.every((q) => q.question && q.options.length && q.options.every((o) => o.label)) ? { kind: 'question', questions } : undefined;
}
// picks: one { i: [option index], text? } per question, from the browser. Returns the { question: answer } map the CLI
// takes in updatedInput.answers (several picks joined with ", "), plus what the audit log records — never the free text.
function answersFrom(ask, picks) {
  if (ask?.kind !== 'question' || !Array.isArray(picks) || picks.length !== ask.questions.length) return null;
  const answers = {}, chosen = [];
  for (let n = 0; n < picks.length; n++) {
    const q = ask.questions[n], idx = Array.isArray(picks[n]?.i) ? picks[n].i : [];
    const text = typeof picks[n]?.text === 'string' ? picks[n].text.trim().slice(0, 500) : '';
    if (!idx.every((i) => Number.isInteger(i) && i >= 0 && i < q.options.length) || new Set(idx).size !== idx.length) return null;
    if (idx.length + (text ? 1 : 0) === 0 || (!q.multiSelect && idx.length + (text ? 1 : 0) > 1)) return null;
    const labels = idx.map((i) => q.options[i].label);
    answers[q.question] = (text ? [...labels, text] : labels).join(', ');
    chosen.push((text ? [...labels, '(typed answer)'] : labels).join(', '));
  }
  return { answers, chosen };
}
const execP = (cmd, args) => new Promise((resolve) => execFile(cmd, args, { timeout: 3000 }, (_e, out) => resolve(out || '')));
// Approve / Deny from the queue (#44).
// The hook helper's request stays open; a click arrives over that terminal's own WebSocket (same
// Origin/Host/token guards as input) and is answered with {decision}. Nothing is typed into a PTY, and
// no click means no decision: the helper prints nothing and the CLI shows its normal prompt.
const APPROVAL_HOLD_MS = Math.floor(positiveEnvNumber('TD_APPROVAL_HOLD_MS', 120000));
const AUDIT_MAX_BYTES = 10 * 1024 * 1024;
// Opt-in allow-rules (#44 phase 2).
// OFF by default and none shipped. A rule is derived server-side from a command you were just shown
// (reqId), so the client never supplies a pattern, never a regex; matching + the deny-list live in
// scripts/approval-rules.js (pinned by scripts/check-rules.js). Stored 0600 in ~/.termdeck. Every firing is
// an audit entry (source 'rule') and a toast. Same trust as terminal input: a local process that can already
// drive termdeck could also create a rule — keep the loopback bind / token.
const RULES_FILE = path.join(os.homedir(), '.termdeck', 'approval-rules.json');
const RECENT_REQ_MS = 10 * 60 * 1000, MAX_RULES = 100, MAX_HELD = 5;   // MAX_HELD: requests held per terminal (#286); more fall back to the CLI's own prompt
const validRule = (r) => r && typeof r.id === 'string' && r.tool === 'Bash' && typeof r.agent === 'string' && (r.mode === 'exact' || r.mode === 'prefix')
  && typeof r.pattern === 'string' && r.pattern && typeof r.dir === 'string' && path.isAbsolute(r.dir);

module.exports = function agentApi({ apiGuard, hasAuthCookie, secret, live, logDir, linkBase }) {
  const notify = (() => {   // #84: optional outgoing webhook; off unless TD_NOTIFY_URL is set
    const n = require('./notify');
    try { return n.createNotifier(n.configFrom(process.env)); }
    catch (e) { console.error(`  TD_NOTIFY_URL ignored: ${e.message}`); return () => {}; }
  })();
  const keepStore = createStore(path.join(os.homedir(), '.termdeck', 'keep-awake.json'), { parse: (j) => ({ enabled: j.enabled === true }), serialize: (v) => v, version: 1 });
  const keepAwake = createKeepAwake({
    enabled: () => keepStore.load().enabled,
    lastOutput: (id) => live.get(id)?.outAt || 0,
    onChange: (state) => { for (const t of live.values()) if (t.ws) send(t.ws, { type: 'awake', ...state }); },
  });
  process.on('exit', keepAwake.release);
  let snoozeUntil = 0;   // #284: the browser's notification snooze, so the webhook pauses too; lost on restart = notifies as before
  const pendingApprovals = new Map();   // terminal id -> Map(reqId -> { reqId, res, ev, timer }): several per terminal, e.g. parallel sub-agents (#286)
  const approvalAudit = [];             // newest last, capped; also appended to TD_LOG_DIR/approvals.jsonl when set
  function recordApproval(entry) {
    if (typeof entry.detail === 'string') entry = { ...entry, detail: redact(entry.detail) };
    approvalAudit.push(entry); if (approvalAudit.length > 200) approvalAudit.shift();
    if (logDir) try {
      fs.mkdirSync(logDir, { recursive: true, mode: 0o700 });
      const f = path.join(logDir, 'approvals.jsonl');
      try { if (fs.statSync(f).size > AUDIT_MAX_BYTES) fs.renameSync(f, path.join(logDir, 'approvals.1.jsonl')); } catch {}   // keep this + one previous file
      fs.appendFileSync(f, JSON.stringify(entry) + '\n', { mode: 0o600 });
    } catch {}
  }
  const isAsk = (p) => p.ev.type === 'ask';   // a script's question (#224): only a click, the timeout or the script ending settles it
  function settleOne(id, p, decision, source, answered) {
    const m = pendingApprovals.get(id); m?.delete(p.reqId); if (m && !m.size) pendingApprovals.delete(id);
    clearTimeout(p.timer);
    recordApproval({ ts: Date.now(), id, agent: p.ev.agent, tool: p.ev.tool, detail: p.ev.detail, files: p.ev.files, cwd: p.ev.cwd, decision, ...(isAsk(p) ? { source: 'ask', by: source } : { source }), ...(answered ? { answer: answered.chosen } : {}) });
    if (!p.res.writableEnded) { if (decision) p.res.json({ decision, ...(answered ? { answers: answered.answers } : {}) }); else p.res.status(204).end(); }
    const s = live.get(id); if (s?.ws) send(s.ws, { type: 'approval', reqId: p.reqId, done: true, decision, source });
    if (!isAsk(p) && source !== 'timeout') keepAwake.resume(id, p.ev.sub || '');   // answered: the agent is working again
  }
  // decision: 'allow' | 'deny' | null (= no decision, CLI asks as usual); answered: { answers, chosen } for a question (#280).
  // only: a reqId, or a predicate over the held request; omitted = every request held for this terminal (#286).
  function settleApproval(id, decision, source, answered, only) {
    const m = pendingApprovals.get(id); if (!m) return false;
    let any = false;
    for (const p of [...m.values()]) {
      if (only !== undefined && (typeof only === 'string' ? p.reqId !== only : !only(p))) continue;
      settleOne(id, p, decision, source, answered); any = true;
    }
    return any;
  }
  // Keep this request open until it is answered, times out, or its sender is gone.
  function hold(id, ev, res) {
    const p = { reqId: ev.reqId, res, ev, timer: setTimeout(() => settleApproval(id, null, 'timeout', undefined, ev.reqId), APPROVAL_HOLD_MS) };
    if (!pendingApprovals.has(id)) pendingApprovals.set(id, new Map());
    pendingApprovals.get(id).set(ev.reqId, p);
    res.on('close', () => { if (pendingApprovals.get(id)?.get(ev.reqId) === p) settleApproval(id, null, 'terminal', undefined, ev.reqId); });   // helper gone: the CLI was answered or died
  }
  // The link never comes from the event's request: any local program can send one, with any header.
  const webhook = (s, id, ev) => {
    if (Date.now() >= snoozeUntil) notify(id, ev, { project: path.basename(s.cwd || '') || 'termdeck', link: `${linkBase()}/#t=${encodeURIComponent(id)}` });
  };
  // #224. Kept apart from the agent path on purpose: these never tag a tab as an agent, never release a held request, and
  // an allow-rule never sees them.
  function scriptEvent(req, res, s) {
    const b = req.body, message = oneLine(b.message), bad = (error) => res.status(400).json({ error });
    if (b.type === 'status') {
      const labels = { ...s.labels };
      for (const k of ['label', 'phase']) if (b[k] !== undefined) labels[k] = (oneLine(b[k]) ?? '').slice(0, LABEL_MAX);
      s.labels = labels;                                              // replayed to a reattaching browser
      if (s.ws) send(s.ws, { type: 'labels', ...labels });
      return res.status(204).end();
    }
    if (!message) return bad('no text');
    if (b.type === 'notify') {
      if (!NOTIFY_LEVELS.has(b.level)) return bad('unknown level');
      const text = message.slice(0, NOTE_MAX);
      webhook(s, b.id, { type: 'notify', tool: b.level, detail: text });
      if (s.ws) send(s.ws, { type: 'notify', level: b.level, message: text });
      return res.status(204).end();
    }
    if (message.length > QUESTION_MAX) return bad(`the question is too long (max ${QUESTION_MAX} characters)`);   // never cut: you would approve half of it
    if (!s.ws) return res.json({ decision: null, reason: 'no browser is open' });
    if ((pendingApprovals.get(b.id)?.size || 0) >= MAX_HELD) return res.json({ decision: null, reason: 'too many requests are waiting' });
    const ev = { type: 'ask', agent: 'script', tool: 'ask', detail: message, reqId: crypto.randomUUID(), ts: Date.now() };
    hold(b.id, ev, res);
    webhook(s, b.id, { ...ev, type: 'permission_request' });   // someone has to answer: the same phone alert as an approval
    send(s.ws, { type: 'ask', event: ev });
  }
  // Plan limits (#282): the latest reading per account, in memory. Never agent state: a reading can arrive while a request
  // waits for your click and must not release it.
  const limits = new Map();   // "agent account" -> { agent, account, windows: [{ minutes, used, resetsAt }], at }
  function limitsEvent(req, res, s) {
    const b = req.body, agent = cap(oneLine(b.agent), 32), account = cap(oneLine(b.account), 200), now = Date.now();
    const windows = (Array.isArray(b.windows) ? b.windows.slice(0, 4) : [])
      .filter((w) => Number.isInteger(w?.minutes) && w.minutes > 0 && w.minutes <= 44640 && Number.isFinite(w.used) && w.used >= 0 && Number.isFinite(w.resetsAt))
      .map((w) => ({ minutes: w.minutes, used: Math.min(100, w.used), resetsAt: w.resetsAt * 1000 }))
      .filter((w) => w.resetsAt > now && w.resetsAt <= now + w.minutes * 60000 + 3600000);   // an hour of slack: clocks differ
    if (!agent || !account || !windows.length) return res.status(400).end();
    res.status(204).end();
    if (Number.isFinite(b.seq) && s.limitSeq === b.seq) return;       // the same numbers again: another terminal may have newer ones
    s.limitSeq = b.seq;
    const key = agent + ' ' + account, old = limits.get(key), r = { agent, account, windows, at: now };
    if (!old && limits.size >= MAX_ACCOUNTS) return;
    limits.set(key, r);
    if (old && JSON.stringify(old.windows) === JSON.stringify(windows)) return;
    for (const t of live.values()) if (t.ws) send(t.ws, { type: 'limits', reading: r });
  }
  const recentReqs = new Map();         // reqId -> { agent, tool, command, cwd, ts }
  const rulesFile = createStore(RULES_FILE, {   // shared safely by several servers; an unreadable file is kept aside, never overwritten
    parse: (j) => {
      if (j.rules !== undefined && !Array.isArray(j.rules)) throw new Error('"rules" is not a list');
      return { enabled: j.enabled === true, rules: (j.rules || []).filter(validRule).slice(0, MAX_RULES) };
    },
    serialize: (v) => v,
    version: 1,
  });
  function updateRules(fn) {
    try { return rulesFile.update(fn); } catch (e) { console.error('  [rules] save failed:', e.message); return undefined; }
  }

  const api = express.Router();
  // "Stop server" from the footer globe: SIGTERM whatever listens on `port`, but only if it is the pane's own
  // shell or a descendant of it — the client sends an id+port, never a pid, so this can't kill arbitrary processes.
  api.post('/api/stop-port', apiGuard, async (req, res) => {
    const b = req.body, port = Number(b?.port);
    const s = b && typeof b.id === 'string' ? live.get(b.id) : null;
    if (!s || s.isLog || !Number.isInteger(port) || port < 1 || port > 65535) return res.status(400).end();
    if (isWindows) return res.status(501).json({ error: 'not supported on Windows' });
    const root = s.tmuxName
      ? parseInt(await execP('tmux', ['display-message', '-p', '-t', tmuxTarget(s.tmuxName, true), '#{pane_pid}']), 10)   // the pty pid is only the tmux client
      : s.term?.pid;
    if (!root) return res.status(404).json({ error: 'shell not found' });
    const kids = new Map();                                                 // ppid → [pid]
    for (const line of (await execP('ps', ['-A', '-o', 'pid=,ppid='])).split('\n')) {
      const [pid, ppid] = line.trim().split(/\s+/).map(Number);
      if (pid && ppid >= 0) kids.set(ppid, [...(kids.get(ppid) || []), pid]);
    }
    const tree = new Set([root]);
    for (const pid of tree) for (const k of kids.get(pid) || []) tree.add(k);
    const listeners = (await execP('lsof', ['-nP', '-iTCP:' + port, '-sTCP:LISTEN', '-t'])).split('\n').map(Number).filter(Boolean);
    const targets = listeners.filter((pid) => tree.has(pid) && pid !== root && pid !== process.pid);
    if (!targets.length) return res.status(404).json({ error: 'no server found on :' + port + ' in this terminal' });
    for (const pid of targets) { try { process.kill(pid, 'SIGTERM'); } catch {} }
    res.json({ ok: true, pids: targets });
  });
  api.post('/api/agent-events', apiGuard, (req, res) => {
    const b = req.body;
    if (!b || typeof b !== 'object' || typeof b.id !== 'string' || !(AGENT_EVT_TYPES.has(b.type) || SCRIPT_EVT_TYPES.has(b.type) || b.type === 'limits')) return res.status(400).end();
    if (b.type === 'sub_stop' && !cap(b.sub, 64)) return res.status(400).end();   // without an id it would read as the main agent's
    const s = live.get(b.id), running = runningSubs(b);
    // Trusted = this terminal's own hook (TD_HOOK_AUTH) or the browser. Untrusted = shells started before TD_HOOK_AUTH
    // existed (still show working / waiting / needs approval), or any other local program: display only — never held
    // for a click, never answered by a rule, never settles or supersedes a real held request, never keeps the machine awake.
    const ownHook = tokenEq(req.get('x-td-hook-auth') || '', access.hookAuth(secret, b.id));
    const trusted = hasAuthCookie(req) || ownHook;
    // #281: a tmux agent goes on working with its browser closed, when the terminal is no longer in `live`. Its own hook
    // only: a signed-in caller could otherwise invent terminals that hold the machine awake.
    if (!s && ownHook && AGENT_EVT_TYPES.has(b.type) && VALID_ID.test(b.id)) keepAwake.event(b.id, { type: b.type, sub: cap(b.sub, 64), subs: running.map((x) => x.id) });
    if (!s || s.isLog) return res.status(404).end();
    const now = Date.now();
    if (now - (s.evtWin || 0) > 1000) { s.evtWin = now; s.evtCount = 0; }
    if (++s.evtCount > 30) return res.status(429).end();           // 30 events/s per terminal
    if (SCRIPT_EVT_TYPES.has(b.type)) return trusted ? scriptEvent(req, res, s) : res.status(403).json({ error: "this terminal's own TD_HOOK_AUTH is missing or wrong" });
    if (b.type === 'limits') return trusted ? limitsEvent(req, res, s) : res.status(403).end();
    if (!trusted && pendingApprovals.has(b.id)) return res.status(204).end();   // can't clear or hide a request awaiting your click
    const ev = { type: b.type, agent: cap(b.agent, 32), tool: cap(b.tool, 64), detail: cap(b.detail, 200), session: cap(b.session, 64), ts: now, trusted };   // trusted: loops in the browser act on no other event (#233)
    if (Array.isArray(b.files)) ev.files = b.files.slice(0, 10).map((f) => cap(f, 300)).filter(Boolean);
    if (Number.isFinite(b.tokens)) ev.tokens = b.tokens;
    if (Number.isFinite(b.cost))   ev.cost = b.cost;
    if (Number.isFinite(b.cacheTokens)) ev.cache = b.cacheTokens;   // cache reads, shown beside tokens (#85)
    if (Number.isFinite(b.subTokens)) { ev.subTokens = b.subTokens; ev.subCache = Number.isFinite(b.subCacheTokens) ? b.subCacheTokens : 0; }   // sub-agents, apart from the main conversation (#230)
    // Any event other than the request itself means the agent moved on (you answered in the terminal) — that agent only:
    // a sub-agent's event must not release the main agent's request, or the other way round (#286).
    ev.sub = cap(b.sub, 64);
    if (ev.sub) ev.subType = line(b.subType, 64);
    if (trusted && b.type !== 'permission_request') settleApproval(b.id, null, 'terminal', undefined, (p) => !isAsk(p) && (p.ev.sub || '') === (ev.sub || ''));
    if (trusted) {
      const before = JSON.stringify([...(s.subs?.values() || [])]);
      trackSubs(s, b, ev, running);
      const list = [...s.subs.values()];
      if (s.ws && JSON.stringify(list) !== before) send(s.ws, { type: 'subs', list });   // before the event itself: on `stop` the browser asks whether any are left
    }
    if (b.type === 'sub_stop') {                                    // one sub-agent ended: not the state of the terminal's agent
      if (trusted) keepAwake.event(b.id, ev);
      return res.status(204).end();
    }
    // #44 phase 2: an opt-in allow-rule answers on its own — visibly (audit entry + toast), never for a deny-list command.
    // #280: a question or plan is only ever answered by a click — it never takes the rule path below.
    const ask = trusted && b.type === 'permission_request' && b.wait === true ? cleanAsk(b.ask, ev.tool) : undefined;
    if (ask) { ev.ask = ask; ev.detail = (ask.kind === 'question' ? ask.questions[0].question : ask.plan.replace(/^[#\s]+/, '').split('\n')[0]).slice(0, 200); }
    const cmd = trusted && !ask && b.type === 'permission_request' && b.wait === true && typeof b.command === 'string' ? b.command.slice(0, 4000) : null;
    if (cmd !== null) {
      const full = { agent: ev.agent, tool: ev.tool, command: cmd, cwd: cap(b.cwd, 500) };
      const risk = rules.riskReason(cmd);
      const ruleSet = rulesFile.load();                              // re-read if another server changed it
      const hit = !risk && ruleSet.enabled && ruleSet.rules.find((r) => rules.matches(r, full));
      if (hit) {
        recordApproval({ ts: now, id: b.id, agent: ev.agent, tool: ev.tool, detail: ev.detail, cwd: full.cwd, decision: 'allow', source: 'rule', ruleId: hit.id });
        if (s.ws) send(s.ws, { type: 'autoallow', tool: ev.tool, detail: ev.detail, rule: hit.pattern });
        return res.json({ decision: 'allow' });
      }
      if (risk) ev.risk = risk;                                       // shown on the row: this one always needs a click
      ev.cwd = full.cwd;
    }
    // #44: a permission request from a hook that can take a decision back (b.wait) is held open until the
    // browser answers. Only with a browser attached — otherwise nobody could click, so fall through at once.
    const held = trusted && b.wait === true && b.type === 'permission_request' && !!s.ws && (pendingApprovals.get(b.id)?.size || 0) < MAX_HELD;
    if (held) {
      ev.reqId = crypto.randomUUID();
      if (cmd !== null) {   // what a later "Always allow" is derived from: only a command you were actually shown
        for (const [k, r] of recentReqs) if (now - r.ts > RECENT_REQ_MS) recentReqs.delete(k);
        if (recentReqs.size >= 50) recentReqs.delete(recentReqs.keys().next().value);
        recentReqs.set(ev.reqId, { agent: ev.agent, tool: ev.tool, command: cmd, cwd: ev.cwd, ts: now });
      }
      hold(b.id, ev, res);
    }
    s.agentEvt = ev;                                                // replayed to a reattaching browser
    if (trusted) keepAwake.event(b.id, { ...ev, subs: running.map((x) => x.id) });
    // #230: its sub-agents still run, nobody is needed yet. Untrusted: an alert, but none of its text
    if (ev.type !== 'stop' || !s.subs?.size) webhook(s, b.id, trusted ? ev : { type: ev.type });
    if (s.ws) send(s.ws, { type: 'agent', event: ev });
    if (!held) res.status(204).end();
  });
  api.post('/api/snooze', apiGuard, (req, res) => {
    const u = req.body?.until;
    if (!Number.isFinite(u) || u < 0) return res.status(400).json({ error: 'until must be a time in ms' });
    snoozeUntil = u; res.status(204).end();
  });
  api.get('/api/limits', apiGuard, (req, res) => res.json([...limits.values()]));
  api.get('/api/keep-awake', apiGuard, (req, res) => res.json(keepAwake.state()));
  api.post('/api/keep-awake', apiGuard, (req, res) => {   // #281: for this machine, whichever browser asks
    if (typeof req.body?.enabled !== 'boolean') return res.status(400).json({ error: 'enabled must be true or false' });
    try { keepStore.update((v) => { v.enabled = req.body.enabled; return true; }); }
    catch (e) { console.error('  [keep-awake] save failed:', e.message); return res.status(500).json({ error: 'could not save the setting' }); }
    keepAwake.changed();
    res.json(keepAwake.state());
  });
  api.get('/api/approvals', apiGuard, (req, res) => res.json(approvalAudit.slice(-50).reverse()));

  api.get('/api/approval-rules', apiGuard, (req, res) => res.json(rulesFile.load()));
  api.post('/api/approval-rules', apiGuard, async (req, res) => {
    const { reqId, mode } = req.body || {};
    const r = recentReqs.get(reqId);
    if (!r || Date.now() - r.ts > RECENT_REQ_MS) return res.status(400).json({ error: 'that request has expired — answer one first' });
    if (r.tool !== 'Bash' || !r.command) return res.status(400).json({ error: 'only shell commands can get a rule' });
    const risk = rules.riskReason(r.command);
    if (risk) return res.status(400).json({ error: 'matches the deny-list (' + risk + ') — always needs a click' });
    const pattern = mode === 'prefix' ? rules.prefixOf(r.command) : mode === 'exact' ? rules.norm(r.command) : null;
    if (!pattern || rules.riskReason(pattern)) return res.status(400).json({ error: 'no safe pattern for that command' });
    if (!r.cwd || !path.isAbsolute(r.cwd)) return res.status(400).json({ error: 'the agent did not report a working directory' });
    let dir = r.cwd;                                        // scope = the repo / worktree root, so a `cd` into a subfolder still matches
    try { dir = (await gitP(['rev-parse', '--show-toplevel'], r.cwd)).trim() || dir; } catch {}
    const rule = updateRules((store) => {
      let found = store.rules.find((x) => x.agent === r.agent && x.mode === mode && x.pattern === pattern && x.dir === dir);
      if (!found) {
        if (store.rules.length >= MAX_RULES) return null;
        found = { id: crypto.randomUUID(), agent: r.agent, tool: 'Bash', mode, pattern, dir, created: Date.now() };
        store.rules.push(found);
      }
      store.enabled = true;
      return found;
    });
    if (rule === null) return res.status(400).json({ error: 'rule limit reached (' + MAX_RULES + ')' });
    if (!rule) return res.status(500).json({ error: 'could not save the rule file' });
    res.json(rule);
  });
  api.delete('/api/approval-rules/:id', apiGuard, (req, res) => {
    updateRules((store) => { const i = store.rules.findIndex((x) => x.id === req.params.id); return i < 0 ? null : store.rules.splice(i, 1); });
    res.status(204).end();
  });
  api.post('/api/approval-rules/enabled', apiGuard, (req, res) => {   // pause / resume without losing the rules
    updateRules((store) => { store.enabled = req.body?.enabled === true; return true; });
    res.json(rulesFile.load());
  });
  return { router: api, keepAwake, approvals: { pending: pendingApprovals, settle: settleApproval, answer(id, picks, reqId) {   // a click on a question card
    const p = pendingApprovals.get(id)?.get(reqId), a = p && answersFrom(p.ev.ask, picks);
    return !!a && settleApproval(id, 'allow', 'click', a, reqId);
  } } };
};
