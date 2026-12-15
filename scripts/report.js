#!/usr/bin/env node
// `termdeck status | notify | ask` (#224): a script running inside a termdeck terminal labels that terminal, raises a
// notification, or asks for a human yes/no. It acts for its own terminal only (TD_ID + TD_HOOK_AUTH from the environment).
// Without `termdeck` on the PATH (npx, a git clone):   node "$(dirname "$TD_HOOK")/report.js" ask "Deploy?"
const { parseArgs } = require('util');
const { postEvent } = require('./td-post');

const LEVELS = ['waiting', 'failed', 'done'];
const FAILED = 3;   // not 1 or 2: for `ask` those mean "denied" and "no answer"
const USAGE = `Usage (inside a termdeck terminal):
  termdeck status --label "PROJ-123" --phase develop    label this terminal ("" clears one, --clear clears both)
  termdeck notify [--level waiting|failed|done] "text"  toast, desktop notification and webhook (default: done)
  termdeck ask "question"                               wait for Approve / Deny in termdeck

Exit codes: 0 ok / approved, 1 denied, 2 no answer, 3 could not do it (usage, not in termdeck, server unreachable)
`;
const fail = (msg, usage) => { process.stderr.write(`termdeck: ${msg}\n${usage ? '\n' + USAGE : ''}`); process.exit(FAILED); };

function eventFrom(cmd, args) {
  const text = { type: 'string' };
  const options = { status: { label: text, phase: text, clear: { type: 'boolean' } }, notify: { level: text }, ask: {} }[cmd];
  if (!options) fail(`unknown command "${cmd ?? ''}"`, true);
  if (args.includes('-h') || args.includes('--help')) { process.stdout.write(USAGE); process.exit(0); }
  let parsed; try { parsed = parseArgs({ args, options, allowPositionals: cmd !== 'status' }); } catch (e) { fail(e.message, true); }
  const v = parsed.values, message = parsed.positionals.join(' ').trim();
  if (cmd === 'status') {
    if (!v.clear && v.label === undefined && v.phase === undefined) fail('status needs --label, --phase or --clear', true);
    return v.clear ? { type: 'status', label: '', phase: '' } : { type: 'status', label: v.label, phase: v.phase };
  }
  if (!message) fail(`${cmd} needs a text`, true);
  if (cmd === 'ask') return { type: 'ask', message };
  const level = v.level ?? 'done';
  if (!LEVELS.includes(level)) fail(`--level must be one of ${LEVELS.join(', ')}`, true);
  return { type: 'notify', level, message };
}

const ev = eventFrom(process.argv[2], process.argv.slice(3));
const { TD_ID, TD_URL } = process.env;
if (!TD_ID || !TD_URL) fail('not inside a termdeck terminal (TD_ID and TD_URL are not set)');
if (ev.type === 'ask') process.stderr.write('termdeck: waiting for Approve / Deny in the agent queue…\n');
postEvent({ id: TD_ID, ...ev }, ev.type === 'ask' ? 0 : 5000, (r) => {   // ask: the server ends the wait (TD_APPROVAL_HOLD_MS)
  if (!r) fail('the termdeck server did not answer');
  if (r.status === 404) fail('termdeck has no open window for this terminal');
  let j = {}; try { j = JSON.parse(r.body); } catch {}
  if (r.status >= 300) fail(j.error || `the server refused it (HTTP ${r.status})`);
  if (ev.type !== 'ask') process.exit(0);
  if (j.decision === 'allow') { process.stderr.write('termdeck: approved\n'); process.exit(0); }
  if (j.decision === 'deny') { process.stderr.write('termdeck: denied\n'); process.exit(1); }
  process.stderr.write(`termdeck: no answer${j.reason ? ` (${j.reason})` : ''}\n`); process.exit(2);
});
