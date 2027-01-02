// node scripts/sub-agents.test.js — running Claude Code sub-agents (#230) against a real server: the list the browser gets, what
// changes it and what must not, the replay after a reload, and the `stop` webhook that waits for the last one.
const assert = require('assert');
const fs = require('fs');
const http = require('http');
const net = require('net');
const os = require('os');
const path = require('path');
const { spawn } = require('child_process');
const WebSocket = require('ws');
const { hookAuth } = require('./access');

const home = fs.mkdtempSync(path.join(os.tmpdir(), 'td-subs-'));
const free = () => new Promise((ok) => { const s = net.createServer().listen(0, '127.0.0.1', () => { const p = s.address().port; s.close(() => ok(p)); }); });
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const until = async (fn, ms = 5000) => { for (let t = 0; t < ms; t += 50) { const v = fn(); if (v) return v; await sleep(50); } return null; };

(async () => {
  const hooks = [];
  const sink = http.createServer((req, res) => { let b = ''; req.on('data', (c) => { b += c; }).on('end', () => { hooks.push(JSON.parse(b)); res.end(); }); });
  await new Promise((ok) => sink.listen(0, '127.0.0.1', ok));
  const port = await free(), url = `http://127.0.0.1:${port}`;
  const srv = spawn(process.execPath, [path.join(__dirname, '..', 'server.js')], {
    env: { ...process.env, HOME: home, USERPROFILE: home, PORT: String(port), NO_TMUX: '1', NO_OPEN: '1', TD_NOTIFY_URL: `http://127.0.0.1:${sink.address().port}/`, TD_NOTIFY_EVENTS: 'stop' },
    stdio: ['ignore', 'ignore', 'pipe'] });
  let srvErr = ''; srv.stderr.on('data', (d) => { srvErr += d; });
  const done = (code) => { srv.once('exit', () => { try { fs.rmSync(home, { recursive: true, force: true }); } catch {} process.exit(code); }); srv.kill(); sink.close(); };
  try {
    const secretOf = () => { try { return fs.readFileSync(path.join(home, '.termdeck', 'token'), 'utf8').trim(); } catch { return ''; } };
    const open = async (id) => {
      for (let i = 0; i < 100; i++) {
        const b = await new Promise((ok) => {
          const ws = new WebSocket(`ws://127.0.0.1:${port}/?id=${id}`, { headers: { Origin: url, Cookie: 'td_token=' + secretOf() } });
          const msgs = []; ws.on('message', (raw) => msgs.push(JSON.parse(raw)));
          ws.on('open', () => ok({ ws, msgs })); ws.on('error', () => ok(null));
        });
        if (b) { assert.ok(await until(() => b.msgs.some((m) => m.type === 'attach'))); return b; }
        await sleep(100);
      }
      assert.fail('server did not start\n' + srvErr);
    };
    // Each case gets its own terminal. send() returns the list the browser then holds, as "id:type:desc:tool".
    const terminal = async (id) => {
      const t = { ...await open(id), id, seen: 0 };
      const auth = { 'X-TD-Hook-Auth': hookAuth(secretOf(), id) };
      t.post = (body, hdr = auth) => fetch(url + '/api/agent-events', { method: 'POST', headers: { 'Content-Type': 'application/json', ...hdr }, body: JSON.stringify({ id, agent: 'claude', session: 'one', ...body }) });
      t.list = () => (t.msgs.filter((m) => m.type === 'subs').at(-1)?.list || []).map((a) => [a.id, a.type, a.desc, a.tool].map((x) => x ?? '').join(':'));
      t.send = async (body, hdr) => { const n = t.msgs.length, r = await t.post(body, hdr); await until(() => t.msgs.length > n, 150); assert.strictEqual(r.status, 204); return t.list(); };
      return t;
    };
    const run = (...ids) => ids.map((id) => ({ id, type: 'Explore', desc: 'look ' + id }));

    const a = await terminal('w1-t1');
    assert.deepStrictEqual(await a.send({ type: 'tool_start', tool: 'Agent' }), [], "the main agent's own events add nothing");
    // Each hook is its own process, so a sub-agent's first event can overtake the result that launched it.
    assert.deepStrictEqual(await a.send({ type: 'tool_start', tool: 'Bash', sub: 'a1', subType: 'Explore' }), ['a1:Explore::Bash']);
    assert.deepStrictEqual(await a.send({ type: 'tool_end', tool: 'Agent', launched: { id: 'a1', desc: 'find\u202e \x1b[31mit' } }), ['a1:Explore:find [31mit:Bash']);
    assert.deepStrictEqual(await a.send({ type: 'tool_end', tool: 'Agent', launched: { id: 'a2', type: 'Plan', desc: 'x'.repeat(500) } }), ['a1:Explore:find [31mit:Bash', 'a2:Plan:' + 'x'.repeat(120) + ':']);
    // A main `stop` replaces the list (a3 was missed, a2 was stopped by hand) and keeps what a running one is doing.
    const n = a.msgs.length;
    assert.deepStrictEqual(await a.send({ type: 'stop', subs: run('a1', 'a3') }), ['a1:Explore:look a1:Bash', 'a3:Explore:look a3:']);
    await until(() => a.msgs.slice(n).some((m) => m.type === 'agent'));
    assert.deepStrictEqual(a.msgs.slice(n).map((m) => m.type).filter((x) => x === 'subs' || x === 'agent'), ['subs', 'agent'], 'the list comes before the event');
    assert.deepStrictEqual(await a.send({ type: 'tool_end', tool: 'Bash', sub: 'a1' }), ['a1:Explore:look a1:', 'a3:Explore:look a3:']);
    // Claude Code's own helper runs end too, with an id nobody launched.
    assert.strictEqual((await a.send({ type: 'sub_stop', sub: 'helper' })).length, 2);
    // A sub-agent's last tool result can arrive after its end: it must not come back. A new call means it was woken again.
    await a.send({ type: 'sub_stop', sub: 'a3' });
    assert.strictEqual((await a.send({ type: 'tool_end', tool: 'SubagentHandback', sub: 'a3', subType: 'Explore' })).length, 1);
    assert.strictEqual((await a.send({ type: 'tool_start', tool: 'Read', sub: 'a3', subType: 'Explore' })).length, 2);
    // Another local program: display only.
    for (const body of [{ type: 'sub_stop', sub: 'a1' }, { type: 'tool_start', tool: 'Bash', sub: 'evil' }, { type: 'stop' }]) assert.strictEqual((await a.send(body, {})).length, 2, 'untrusted ' + body.type);
    assert.strictEqual((await a.post({ type: 'sub_stop' })).status, 400, 'without an id it would read as the main agent');

    // A reload: the list comes back, before the last event.
    await a.send({ type: 'stop', subs: run('a1', 'a3') });
    a.ws.close(); await sleep(200); Object.assign(a, await open('w1-t1'));
    assert.ok(await until(() => a.msgs.some((m) => m.type === 'agent')));
    assert.deepStrictEqual(a.msgs.map((m) => m.type).filter((x) => x === 'subs' || x === 'agent'), ['subs', 'agent']);
    assert.strictEqual(a.list().length, 2);

    // A sub-agent's held request ends with it. Nothing else about the terminal changes: no agent event, no webhook.
    let held = null; const ask = a.post({ type: 'permission_request', tool: 'Bash', detail: 'npm test', wait: true, sub: 'a1', subType: 'Explore' }).then((r) => { held = r.status; });
    const main = a.post({ type: 'permission_request', tool: 'Bash', detail: 'ls', wait: true }).then((r) => { held = 'main ' + r.status; });
    assert.ok(await until(() => a.msgs.filter((m) => m.type === 'agent' && m.event.reqId).length === 2));
    assert.ok(a.msgs.some((m) => m.type === 'agent' && m.event.subType === 'Explore'));
    const events = a.msgs.filter((m) => m.type === 'agent').length;
    assert.strictEqual((await a.send({ type: 'sub_stop', sub: 'a1' })).length, 1);
    await ask; await sleep(100);
    assert.strictEqual(held, 204, "released, and the main agent's request is still held");
    assert.strictEqual(a.msgs.filter((m) => m.type === 'agent').length, events);
    assert.deepStrictEqual(hooks, [], 'no webhook while sub-agents run');
    await a.send({ type: 'sub_stop', sub: 'a3' });
    assert.deepStrictEqual(await a.send({ type: 'stop', subs: [] }), []); await main;
    assert.ok(await until(() => hooks.length === 1), 'one webhook when none are left');

    // An older Claude Code sends no list: empty, never a leftover. So does another conversation, or another CLI in this terminal.
    const b = await terminal('w2-t1');
    for (const [what, body] of [['no list', { type: 'stop' }], ['new session', { type: 'prompt_submit', session: 'two' }]]) {
      assert.strictEqual((await b.send({ type: 'stop', subs: run('b1') })).length, 1);
      assert.deepStrictEqual(await b.send(body), [], what);
    }
    const c = await terminal('w3-t1'), before = hooks.length;     // a terminal of its own: webhooks are throttled per terminal
    await c.send({ type: 'stop', subs: run('b1') });
    assert.deepStrictEqual(await c.send({ type: 'stop', agent: 'codex', session: 'three' }), [], 'codex');
    assert.ok(await until(() => hooks.length > before), "the other CLI's stop is announced");
    // Another CLI's sub-agents are not followed: nothing would ever remove them.
    assert.deepStrictEqual(await b.send({ type: 'tool_start', agent: 'codex', tool: 'Bash', sub: 'c1', subType: 'x' }), []);
    await b.send({ type: 'stop', agent: 'codex', subs: run('c1') }); assert.deepStrictEqual(b.list(), []);
    // At most 20, and junk in the list is dropped.
    assert.strictEqual((await b.send({ type: 'stop', subs: [null, 5, { id: 7 }, ...run(...Array.from({ length: 30 }, (_, i) => 'm' + i))] })).length, 20);

    // Browser closed, tmux agent goes on: the terminal is unknown here, but its sub-agent still counts for keep-awake (#281).
    const gone = (body) => fetch(url + '/api/agent-events', { method: 'POST', headers: { 'Content-Type': 'application/json', 'X-TD-Hook-Auth': hookAuth(secretOf(), 'w9-t1') }, body: JSON.stringify({ id: 'w9-t1', agent: 'claude', ...body }) });
    const working = async () => (await (await fetch(url + '/api/keep-awake', { headers: { Cookie: 'td_token=' + secretOf() } })).json()).count;
    const base = await working();
    assert.strictEqual((await gone({ type: 'stop', subs: run('g1') })).status, 404);
    assert.strictEqual(await working(), base + 1);
    await gone({ type: 'sub_stop', sub: 'g1' });
    assert.strictEqual(await working(), base);

    a.ws.close(); b.ws.close(); c.ws.close(); console.log('sub-agents.test: ok'); done(0);
  } catch (e) { console.error(e); done(1); }
})();
