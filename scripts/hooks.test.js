// node scripts/hooks.test.js — Copilot's flat hook file: install is idempotent, keeps foreign entries, uninstall removes only ours (#139)
const assert = require('assert');
const { plan, isOurs, wrapLine, NO_LINE } = require('./hooks');

const first = plan({}, 'copilot', 'install');
assert.strictEqual(first.added.length, 6);
assert.strictEqual(Object.keys(first.next)[0], 'version');
assert.strictEqual(first.next.hooks.PermissionRequest[0].timeoutSec, 130);   // must outlive the ~125 s approval hold
assert.strictEqual(first.next.hooks.PreToolUse[0].timeoutSec, 5);
assert.deepStrictEqual(plan(first.next, 'copilot', 'install').added, []);    // idempotent

const foreign = { version: 1, hooks: { PreToolUse: [{ type: 'command', command: 'rtk hook copilot' }] } };
const merged = plan(foreign, 'copilot', 'install').next;
assert.strictEqual(merged.hooks.PreToolUse.length, 2);
const back = plan(merged, 'copilot', 'uninstall').next;
assert.deepStrictEqual(back.hooks.PreToolUse, foreign.hooks.PreToolUse);     // theirs untouched
assert.strictEqual(Object.keys(back.hooks).length, 1);
assert(!isOurs(foreign.hooks.PreToolUse[0]));

// --limits (#282): your own status line is wrapped, and uninstall gives it back exactly.
const line = (o, action, limits) => plan(o, 'claude', action, limits);
const own = { model: 'opus', statusLine: { type: 'command', command: 'bash "/a b/line.sh"  # mine', padding: 2 } };
assert.deepStrictEqual(line(own, 'install').next.statusLine, own.statusLine);                 // only when asked for
const on = line(own, 'install', true);
assert.strictEqual(on.line, 'add');
assert.deepStrictEqual(on.next.statusLine, { type: 'command', command: wrapLine(own.statusLine.command), padding: 2 });
const again = line(on.next, 'install', true);
assert.strictEqual(again.line, 'present'); assert.deepStrictEqual(again.next, on.next);       // never wrapped twice
assert.deepStrictEqual(line(on.next, 'install').next.statusLine, on.next.statusLine);         // a later install without the flag keeps it
assert.deepStrictEqual(line(on.next, 'uninstall').next.statusLine, own.statusLine);
const none = line({}, 'install', true).next;
assert.deepStrictEqual(none.statusLine, { type: 'command', command: wrapLine(NO_LINE) });
assert.ok(!('statusLine' in line(none, 'uninstall').next));
assert.deepStrictEqual(line(own, 'uninstall').next.statusLine, own.statusLine);               // not ours: left alone
const odd = line({ statusLine: { type: 'other' } }, 'install', true);
assert.strictEqual(odd.line, 'foreign'); assert.deepStrictEqual(odd.next.statusLine, { type: 'other' });
console.log('hooks ok');
