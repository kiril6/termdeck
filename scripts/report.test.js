// node scripts/report.test.js — `termdeck status | notify | ask` (#224) against a real server: exit codes, own terminal
// only, and that a script's events stay apart from the agent path (no agent state, no released request, no allow-rule).
const assert = require('assert');
const fs = require('fs');
const http = require('http');
const net = require('net');
const os = require('os');
const path = require('path');
const { spawn } = require('child_process');
const WebSocket = require('ws');
const { hookAuth } = require('./access');

const home = fs.mkdtempSync(path.join(os.tmpdir(), 'td-report-'));
const logDir = path.join(home, 'logs');
const HOLD_MS = 2000;
const free = () => new Promise((ok) => { const s = net.createServer().listen(0, '127.0.0.1', () => { const p = s.address().port; s.close(() => ok(p)); }); });
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const until = async (fn, ms = 5000) => { for (let t = 0; t < ms; t += 50) { const v = fn(); if (v) return v; await sleep(50); } return null; };

(async () => {
  const hooks = [];   // what the webhook receives
  const sink = http.createServer((req, res) => { let b = ''; req.on('data', (c) => { b += c; }).on('end', () => { hooks.push(JSON.parse(b)); res.end(); }); });
  await new Promise((ok) => sink.listen(0, '127.0.0.1', ok));
  const port = await free(), url = `http://127.0.0.1:${port}`;
  const srv = spawn(process.execPath, [path.join(__dirname, '..', 'server.js')], {
    env: { ...process.env, HOME: home, USERPROFILE: home, PORT: String(port), NO_TMUX: '1', NO_OPEN: '1', TD_LOG_DIR: logDir, TD_APPROVAL_HOLD_MS: String(HOLD_MS),
      TD_NOTIFY_URL: `http://127.0.0.1:${sink.address().port}/`, TD_NOTIFY_EVENTS: 'permission_request,notify', TD_NOTIFY_DETAIL: '1' },
    stdio: ['ignore', 'ignore', 'pipe'] });
  let srvErr = ''; srv.stderr.on('data', (d) => { srvErr += d; });
  const done = (code) => { srv.kill(); sink.close(); try { fs.rmSync(home, { recursive: true, force: true }); } catch {} process.exit(code); };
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
    let a = await open('w1-t1'); const other = await open('w2-t1');
    const auth = hookAuth(secretOf(), 'w1-t1');
    const env = { ...process.env, HOME: home, USERPROFILE: home, TD_ID: 'w1-t1', TD_URL: url, TD_HOOK_AUTH: auth };
    const cli = (args, extra = {}) => {
      const p = spawn(process.execPath, [path.join(__dirname, '..', 'server.js'), ...args], { env: { ...env, ...extra } });   // = the `termdeck` command
      let err = ''; p.stderr.on('data', (d) => { err += d; });
      const r = new Promise((ok) => p.on('exit', (code) => ok({ code, err }))); r.proc = p; return r;
    };
    const post = (body, hdr = { 'X-TD-Hook-Auth': auth }) => fetch(url + '/api/agent-events', { method: 'POST', headers: { 'Content-Type': 'application/json', ...hdr }, body: JSON.stringify({ id: 'w1-t1', ...body }) });
    const askOf = (text) => until(() => a.msgs.find((m) => m.type === 'ask' && m.event.detail === text)?.event);
    const click = (reqId, decision) => a.ws.send(JSON.stringify({ type: 'approve', reqId, decision }));
    const audit = () => fs.readFileSync(path.join(logDir, 'approvals.jsonl'), 'utf8').trim().split('\n').map((l) => JSON.parse(l));

    // status: two fields, each kept until changed; capped; no control or direction-changing characters.
    assert.strictEqual((await cli(['status', '--label', 'PROJ-123', '--phase', 'develop'])).code, 0);
    assert.deepStrictEqual(await until(() => a.msgs.find((m) => m.type === 'labels')), { type: 'labels', label: 'PROJ-123', phase: 'develop' });
    assert.strictEqual((await cli(['status', '--phase=a‮b\x1b[31m ' + 'x'.repeat(90)])).code, 0);
    const second = await until(() => a.msgs.filter((m) => m.type === 'labels')[1]);
    assert.strictEqual(second.label, 'PROJ-123', 'the other field is kept');
    assert.ok(second.phase.startsWith('a b [31m x') && second.phase.length === 60, second.phase);

    // notify: toast message and webhook.
    assert.strictEqual((await cli(['notify', '--level', 'failed', 'Phase', 'broke'])).code, 0);
    assert.deepStrictEqual(await until(() => a.msgs.find((m) => m.type === 'notify')), { type: 'notify', level: 'failed', message: 'Phase broke' });
    assert.ok(await until(() => hooks.some((h) => h.event === 'notify' && h.detail === 'Phase broke')), 'webhook');

    // ask: 0 approved, 1 denied, 2 no answer.
    let r = cli(['ask', 'Move PROJ-123 to Done?']);
    let ev = await askOf('Move PROJ-123 to Done?');
    assert.ok(await until(() => hooks.some((h) => h.event === 'permission_request' && h.detail === 'Move PROJ-123 to Done?')), 'a question alerts the phone like an approval');
    a.ws.send(JSON.stringify({ type: 'input', data: 'x' }));                        // typing does not answer or release it
    await post({ type: 'tool_start', agent: 'claude', tool: 'Bash' });              // neither does an agent event
    await post({ type: 'status', phase: 'waiting' });
    await sleep(300);
    click(ev.reqId, 'allow');
    assert.strictEqual((await r).code, 0);
    r = cli(['ask', 'two']); click((await askOf('two')).reqId, 'deny');
    assert.strictEqual((await r).code, 1);
    const t0 = Date.now(); r = await cli(['ask', 'three']);
    assert.strictEqual(r.code, 2); assert.ok(Date.now() - t0 >= HOLD_MS - 100, 'held until the timeout');
    r = cli(['ask', 'four']); await askOf('four'); const report = spawn(process.execPath, [path.join(__dirname, 'report.js'), 'ask', 'five'], { env });
    ev = await askOf('five'); report.kill();                                         // the script died: the question goes away
    assert.ok(await until(() => a.msgs.some((m) => m.type === 'approval' && m.reqId === ev.reqId && m.decision === null)));
    click((await askOf('four')).reqId, 'allow'); assert.strictEqual((await r).code, 0, 'the other question is untouched');
    assert.deepStrictEqual(audit().map((l) => [l.tool, l.detail, l.decision, l.source, l.by]), [['ask', 'Move PROJ-123 to Done?', 'allow', 'ask', 'click'], ['ask', 'two', 'deny', 'ask', 'click'],
      ['ask', 'three', null, 'ask', 'timeout'], ['ask', 'five', null, 'ask', 'terminal'], ['ask', 'four', 'allow', 'ask', 'click']]);

    // A script's events never release an agent's held request, and never show up as agent events.
    let agentBody = null;
    const held = post({ type: 'permission_request', agent: 'claude', tool: 'Bash', wait: true, command: 'npm test', cwd: home, detail: 'npm test' }).then(async (x) => { agentBody = x.status === 200 ? await x.json() : x.status; });
    const agentReq = await until(() => a.msgs.find((m) => m.type === 'agent' && m.event.reqId)?.event);
    await post({ type: 'status', label: 'x' }); await post({ type: 'notify', level: 'done', message: 'm' }); await sleep(200);
    assert.strictEqual(agentBody, null, 'still held');
    assert.ok(a.msgs.filter((m) => m.type === 'agent').every((m) => ['tool_start', 'permission_request'].includes(m.event.type)));
    // An allow-rule answers the plain command, never a question, even one with the same text.
    click(agentReq.reqId, 'allow'); await held;
    const rule = await fetch(url + '/api/approval-rules', { method: 'POST', headers: { 'Content-Type': 'application/json', Origin: url, Cookie: 'td_token=' + secretOf() }, body: JSON.stringify({ reqId: agentReq.reqId, mode: 'exact' }) });
    assert.strictEqual(rule.status, 200);
    assert.strictEqual((await (await post({ type: 'permission_request', agent: 'claude', tool: 'Bash', wait: true, command: 'npm test', cwd: home })).json()).decision, 'allow', 'control: the rule works');
    let body = null;
    const asked = post({ type: 'ask', message: 'npm test', agent: 'claude', tool: 'Bash', command: 'npm test', cwd: home, wait: true }).then(async (x) => { body = await x.json(); });
    ev = await askOf('npm test'); await sleep(200);
    assert.strictEqual(body, null, 'no rule answered it'); click(ev.reqId, 'deny'); await asked; assert.strictEqual(body.decision, 'deny');

    // A reload while a question waits: it is sent again as a question, the labels too, and it can still be answered.
    r = cli(['ask', 'after reload?']); await askOf('after reload?');
    a.ws.close(); await sleep(200); a = await open('w1-t1');
    ev = await askOf('after reload?');
    assert.ok(await until(() => a.msgs.some((m) => m.type === 'labels' && m.label === 'x')));   // sent after the question
    assert.ok(!a.msgs.some((m) => m.type === 'agent' && m.event.type === 'ask'));
    click(ev.reqId, 'allow'); assert.strictEqual((await r).code, 0);

    // Own terminal only: this credential for another terminal, or none at all, is refused and reaches nobody.
    for (const body of [{ type: 'status', label: 'evil' }, { type: 'notify', level: 'done', message: 'evil' }, { type: 'ask', message: 'evil' }]) {
      assert.strictEqual((await post({ ...body, id: 'w2-t1' })).status, 403);
      assert.strictEqual((await post(body, {})).status, 403);
    }
    assert.ok(![...other.msgs, ...a.msgs].some((m) => JSON.stringify(m).includes('evil')));
    r = await cli(['ask', 'evil'], { TD_ID: 'w2-t1' });
    assert.strictEqual(r.code, 3); assert.match(r.err, /TD_HOOK_AUTH/);

    // Everything that is not an answer: 3, and a question that is too long is refused, not cut.
    for (const args of [['ask'], ['ask', 'q'.repeat(501)], ['notify', '--level', 'loud', 'x'], ['notify'], ['status'], ['status', '--nope', 'x']]) assert.strictEqual((await cli(args)).code, 3, args.join(' ').slice(0, 40));
    r = await cli(['ask', 'x'], { TD_ID: '', TD_URL: '' }); assert.strictEqual(r.code, 3); assert.match(r.err, /not inside a termdeck terminal/);
    assert.strictEqual((await cli(['notify', 'x'], { TD_ID: 'nope-1', TD_HOOK_AUTH: hookAuth(secretOf(), 'nope-1') })).code, 3);
    // The server moved to another port (tmux keeps the old TD_URL): found through server.json.
    assert.strictEqual((await cli(['notify', 'moved'], { TD_URL: 'http://127.0.0.1:1' })).code, 0);
    assert.ok(await until(() => a.msgs.some((m) => m.type === 'notify' && m.message === 'moved')));
    // No browser on the terminal: nobody can answer, so it returns at once.
    a.ws.close(); await sleep(200);
    const t1 = Date.now(); r = await cli(['ask', 'anyone?']);
    assert.strictEqual(r.code, 2); assert.match(r.err, /no browser/); assert.ok(Date.now() - t1 < HOLD_MS);

    other.ws.close(); console.log('report.test: ok'); done(0);
  } catch (e) { console.error(e); done(1); }
})();
