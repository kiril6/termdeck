// Hold / release state machine of keep-awake (#281), with a fake clock and a fake inhibitor process.
const test = require('node:test');
const assert = require('node:assert');
const { EventEmitter } = require('events');
const { createKeepAwake, holdCommand, toolStatus, GRACE_MS, STALE_MS, CAP_MS } = require('./keep-awake');

function setup({ on = true, available = { ok: true, tool: 'fake' } } = {}) {
  const t = { now: 1e9, on, out: new Map(), children: [], changes: [] };
  t.ka = createKeepAwake({
    enabled: () => t.on, available, now: () => t.now, lastOutput: (id) => t.out.get(id) || 0, onChange: (s) => t.changes.push(s),
    start: () => { const c = new EventEmitter(); c.killed = false; c.kill = () => { c.killed = true; c.emit('exit', null); }; t.children.push(c); return c; },
  });
  t.ev = (type, sub, id = 'a') => t.ka.event(id, { type, sub });
  t.wait = (ms) => { t.now += ms; t.ka.tick(); };
  t.holding = () => t.ka.state().holding;
  return t;
}

test('holds while an agent works, releases after the delay', () => {
  const t = setup();
  t.ev('prompt_submit');
  t.ev('tool_start', undefined, 'b');
  assert.deepStrictEqual([t.holding(), t.ka.state().count, t.children.length], [true, 2, 1]);
  t.ev('stop'); t.ev('stop', undefined, 'b');
  t.wait(GRACE_MS - 1);
  assert.strictEqual(t.holding(), true);
  t.wait(1);
  assert.strictEqual(t.holding(), false);
  assert.strictEqual(t.children[0].killed, true);
});

test('off: nothing is started, and switching off releases at once', () => {
  const t = setup({ on: false });
  t.ev('tool_start');
  assert.strictEqual(t.children.length, 0);
  t.on = true; t.ka.changed();
  assert.strictEqual(t.holding(), true);
  t.on = false; t.ka.changed();
  assert.strictEqual(t.children[0].killed, true);
});

test('waiting for approval is not working; answering it is, until the command ends', () => {
  const t = setup();
  t.ev('tool_start'); t.ev('permission_request');
  assert.strictEqual(t.ka.state().count, 0);
  t.ka.resume('a', '');
  assert.strictEqual(t.ka.state().count, 1);
  t.ev('permission_request'); t.wait(GRACE_MS);
  assert.strictEqual(t.holding(), false);
  t.ka.resume('a');   // answered after the hold was released: taken again
  assert.strictEqual(t.holding(), true);
  t.ka.resume('nobody'); t.ev('stop'); t.ka.resume('a');   // nothing waiting: typing changes nothing
  assert.strictEqual(t.ka.state().count, 0);
});

test('a sub-agent asking or ending leaves the others working', () => {
  const t = setup();
  t.ev('tool_start'); t.ev('tool_start', 's1'); t.ev('permission_request', 's1');
  assert.strictEqual(t.ka.state().count, 1);
  t.ev('stop', 's1');
  assert.strictEqual(t.ka.state().count, 1);
});

test('the main agent stops while sub-agents run in the background (#230): still working until they end', () => {
  const t = setup();
  const stop = (subs) => t.ka.event('a', { type: 'stop', subs });
  t.ev('tool_start'); t.ev('tool_start', 's1'); t.ev('permission_request', 's2'); t.ev('tool_start', 's3');
  stop(['s1', 's2']);                          // s3 is gone: stopped by hand, no event of its own
  t.ev('sub_stop', 's1');
  assert.strictEqual(t.ka.state().count, 0, 's2 waits for an answer');
  t.ka.resume('a', 's2');
  assert.strictEqual(t.ka.state().count, 1);
  stop(['s2', 's4']); t.ev('sub_stop', 's2');  // s4: launched, no event yet
  t.wait(GRACE_MS);
  assert.strictEqual(t.holding(), true);
  t.ev('sub_stop', 's4'); stop([]); t.wait(GRACE_MS);
  assert.strictEqual(t.holding(), false);
});

test('silent terminal goes stale; output keeps it working', () => {
  const t = setup();
  t.ev('tool_start');
  t.now += STALE_MS - 1; t.out.set('a', t.now); t.wait(STALE_MS - 1);
  assert.strictEqual(t.holding(), true);
  t.wait(1);                                  // stale: dropped, the release delay starts
  t.wait(GRACE_MS);
  assert.strictEqual(t.holding(), false);
});

test('a closed terminal stops counting', () => {
  const t = setup();
  t.ev('tool_start'); t.ka.forget('a'); t.wait(GRACE_MS);
  assert.strictEqual(t.holding(), false);
});

test('cap: released, and not taken again until everything has been idle', () => {
  const t = setup();
  t.ev('tool_start');
  for (let spent = 0; spent < CAP_MS; spent += STALE_MS / 2) { t.now += STALE_MS / 2; t.ev('tool_start'); }
  assert.strictEqual(t.holding(), false);
  t.ev('stop'); t.wait(GRACE_MS - 1); t.ev('tool_start');   // a short gap is not "idle"
  assert.strictEqual(t.holding(), false);
  t.ev('stop'); t.wait(GRACE_MS); t.ev('tool_start');
  assert.strictEqual(t.holding(), true);
});

test('a failing tool is reported and not respawned until the switch is used', () => {
  const t = setup();
  t.ev('tool_start');
  t.children[0].emit('error', new Error('spawn fake ENOENT'));
  assert.deepStrictEqual([t.holding(), t.ka.state().why], [false, 'spawn fake ENOENT']);
  t.ev('tool_end'); t.wait(GRACE_MS);
  assert.strictEqual(t.children.length, 1);
  t.ka.changed();
  assert.strictEqual(t.children.length, 2);
  t.children[1].emit('exit', null, 'SIGKILL');   // somebody else ended it
  assert.strictEqual(t.ka.state().why, 'fake was stopped (SIGKILL)');
  assert.strictEqual(t.changes.at(-1).why, 'fake was stopped (SIGKILL)', 'and the browsers are told');
});

test('server exit kills the inhibitor; unavailable platform starts none', () => {
  const t = setup();
  t.ev('tool_start'); t.ka.release();
  assert.strictEqual(t.children[0].killed, true);
  const w = setup({ available: toolStatus('win32') });
  w.ev('tool_start');
  assert.deepStrictEqual([w.children.length, w.ka.state().available, !!w.ka.state().why], [0, false, true]);
});

test('the inhibitor is tied to the server and blocks idle sleep only', () => {
  assert.deepStrictEqual(holdCommand('darwin', 42), ['caffeinate', ['-i', '-w', '42']]);
  const [cmd, args] = holdCommand('linux', 42);
  assert.strictEqual(cmd, 'systemd-inhibit');
  assert.ok(args.includes('--what=idle') && args.includes('--pid=42'));
  assert.strictEqual(holdCommand('win32', 42), null);
});
