// Keep the machine awake while agents work (#281): one system sleep inhibitor, held while a hook-fed terminal is
// working. Idle sleep only — the display may turn off; lid close, a chosen Sleep and low battery behave as usual.
const { spawn, execFileSync } = require('child_process');

const GRACE_MS = 5 * 60000;    // after the last agent stops working
const STALE_MS = 30 * 60000;   // no event and no output: interrupted or crashed, no `stop` is coming
const CAP_MS = 8 * 3600000;    // one hold at most, then not again until everything has been idle
const WORKING = new Set(['prompt_submit', 'tool_start', 'tool_end']);

// -w / --pid tie the inhibitor to the server, so even a killed server never leaves the machine held awake.
function holdCommand(platform = process.platform, pid = process.pid) {
  if (platform === 'darwin') return ['caffeinate', ['-i', '-w', String(pid)]];
  if (platform === 'linux') return ['systemd-inhibit', ['--what=idle', '--who=termdeck', '--why=termdeck: agent working', 'tail', `--pid=${pid}`, '-f', '/dev/null']];
  return null;
}
function toolStatus(platform = process.platform) {
  const cmd = holdCommand(platform);
  if (!cmd) return { ok: false, why: 'not supported on this system' };
  if (platform === 'linux') {
    try { execFileSync(cmd[0], ['--version'], { stdio: 'ignore' }); }
    catch { return { ok: false, why: 'systemd-inhibit not found' }; }
  }
  return { ok: true, tool: cmd[0] };
}

function createKeepAwake({ enabled, lastOutput = () => 0, onChange = () => {}, available = toolStatus(), now = Date.now,
  start = () => spawn(...holdCommand(), { stdio: 'ignore' }) }) {
  // terminal id -> { busy, waiting: actors ('' = the main agent, else a sub-agent id), at: last event }
  const agents = new Map();
  let child = null, heldSince = 0, idleSince = 0, capped = false, error = '', count = 0, sent = '';

  const state = () => ({ enabled: enabled(), available: available.ok, why: available.ok ? error : available.why, holding: !!child, count });
  function publish() {
    const s = state(), key = JSON.stringify(s);
    if (key !== sent) { sent = key; onChange(s); }
  }
  function release() { const c = child; child = null; c?.kill(); }
  function acquire() {
    let c;
    try { c = start(); } catch (e) { error = e.message; return; }
    child = c; heldSince = now();
    const failed = (why) => { if (child !== c) return; child = null; error = why; publish(); };   // not us: no respawn loop
    c.on('error', (e) => failed(e.message));                     // without a listener a missing tool would end the server
    c.on('exit', (code, signal) => failed(`${available.tool} ${signal ? `was stopped (${signal})` : `exited (${code})`}`));
  }
  function tick() {
    const t = now();
    count = 0;
    for (const [id, a] of agents) {
      if (t - Math.max(a.at, lastOutput(id)) >= STALE_MS) agents.delete(id);
      else if (a.busy.size) count++;
    }
    idleSince = count ? 0 : idleSince || t;
    const lapsed = !count && t - idleSince >= GRACE_MS;
    if (lapsed) capped = false;
    else if (child && t - heldSince >= CAP_MS) capped = true;
    if (!enabled() || lapsed || capped) release();
    else if (!child && count && available.ok && !error) acquire();
    publish();
  }
  // ev: { type, sub, subs } from the terminal's own hook. subs: ids still running in the background after the main agent's stop (#230).
  function event(id, ev) {
    const a = agents.get(id) || { busy: new Set(), waiting: new Set(), at: 0 };
    const who = ev.sub || '';
    if (WORKING.has(ev.type)) { a.busy.add(who); a.waiting.delete(who); }
    else if (ev.type === 'permission_request') { a.busy.delete(who); a.waiting.add(who); }
    else if (who) { a.busy.delete(who); a.waiting.delete(who); }
    else {                                                      // the main agent's stop / error ends the turn
      const subs = ev.subs || [];
      a.waiting = new Set(subs.filter((w) => a.waiting.has(w)));
      a.busy = new Set(subs.filter((w) => !a.waiting.has(w)));
    }
    a.at = now(); agents.set(id, a); tick();
  }
  // A prompt was answered. The CLI sends nothing until the approved command ends, so it counts as working from here.
  function resume(id, who) {
    const a = agents.get(id), answered = a ? [...a.waiting].filter((w) => who === undefined || w === who) : [];
    if (!answered.length) return;
    for (const w of answered) { a.waiting.delete(w); a.busy.add(w); }
    a.at = now(); tick();
  }
  function forget(id) { if (agents.delete(id)) tick(); }
  function changed() { error = ''; tick(); }                    // the setting was switched: try the tool again

  const timer = setInterval(tick, 15000); timer.unref?.();
  return { event, resume, forget, changed, tick, state, release };
}

module.exports = { createKeepAwake, holdCommand, toolStatus, GRACE_MS, STALE_MS, CAP_MS };
