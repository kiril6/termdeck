// node scripts/limits.test.js — plan limits (#282): the status line keeps its exact input, output and exit code in every
// situation, only the two windows leave the machine's agent, and a reading never touches a request that waits for you.
const assert = require('assert');
const fs = require('fs');
const http = require('http');
const net = require('net');
const os = require('os');
const path = require('path');
const { spawn } = require('child_process');
const WebSocket = require('ws');
const { hookAuth } = require('./access');
const { wrapLine, NO_LINE } = require('./hooks');

const home = fs.mkdtempSync(path.join(os.tmpdir(), 'td-limits-'));
const free = () => new Promise((ok) => { const s = net.createServer().listen(0, '127.0.0.1', () => { const p = s.address().port; s.close(() => ok(p)); }); });
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const until = async (fn, ms = 5000) => { for (let t = 0; t < ms; t += 50) { const v = fn(); if (v) return v; await sleep(50); } return null; };
const soon = Math.floor(Date.now() / 1000) + 3600;
// What Claude Code documents for its status line. CAPTURED has the shape of a real reading (2.1.348), numbers changed: whole numbers, no spend_limit.
const CAPTURED = { five_hour: { used_percentage: 12, resets_at: 1800000000 }, seven_day: { used_percentage: 34, resets_at: 1800100000 } };
const INPUT = JSON.stringify({ session_id: 's', cwd: '/secret/dir', model: { display_name: 'Opus' }, cost: { total_cost_usd: 1.5, total_api_duration_ms: 2300 },
  rate_limits: { five_hour: { used_percentage: 23.5, resets_at: soon }, seven_day: { used_percentage: 41.2, resets_at: soon + 86400 }, spend_limit: { used_percentage: 3 } } }) + '\n';
const sh = (command, env, input = INPUT) => new Promise((ok) => {
  const p = spawn('sh', ['-c', command], { env: { PATH: process.env.PATH, HOME: home, ...env } });
  let out = '', err = ''; p.stdout.on('data', (d) => { out += d; }); p.stderr.on('data', (d) => { err += d; });
  p.stdin.on('error', () => {}); p.on('close', (code) => ok({ code, out, err })); p.stdin.end(input);
});

async function wrapper() {
  const got = []; const sink = http.createServer((req, res) => { let b = ''; req.on('data', (c) => { b += c; }).on('end', () => { got.push({ body: JSON.parse(b), auth: req.headers['x-td-hook-auth'] }); res.writeHead(204).end(); }); });
  await new Promise((ok) => sink.listen(0, '127.0.0.1', ok));
  const inside = { TD_ID: 'w1-t1', TD_URL: `http://127.0.0.1:${sink.address().port}`, TD_HOOK_AUTH: 'x', TD_HOOK: path.join(__dirname, 'td-hook.js') };
  const dir = path.join(home, 'my scripts'); fs.mkdirSync(dir); const file = path.join(dir, 'line.sh');
  fs.writeFileSync(file, '#!/bin/sh\ncat\nprintf "end\\n" >&2\nexit 3\n');
  const yours = { 'a script with spaces in its path': `sh "${file}"`, 'a pipeline': 'cat | tr a-z A-Z', 'two commands and a comment': "printf 'a\\n'; cat # mine", 'a multi-line one': 'x=$(cat)\nif [ -n "$x" ]; then echo "$x"; fi', 'one that ignores its input': 'echo hi', 'a failing one': 'false' };
  const where = { inside, 'outside termdeck': {}, 'helper gone after an update': { ...inside, TD_HOOK: path.join(home, 'gone', 'td-hook.js') }, 'server down': { ...inside, TD_URL: 'http://127.0.0.1:1' } };
  for (const [what, cmd] of Object.entries(yours)) {
    const want = await sh(cmd, {});
    for (const [at, env] of Object.entries(where)) assert.deepStrictEqual(await sh(wrapLine(cmd), env), want, `${what}, ${at}`);
  }
  const hung = net.createServer((s) => { s.on('error', () => {}); }).listen(0, '127.0.0.1'); await new Promise((ok) => hung.on('listening', ok));
  const t0 = Date.now(); await sh(wrapLine('cat'), { ...inside, TD_URL: `http://127.0.0.1:${hung.address().port}` });
  assert.ok(Date.now() - t0 < 3000, 'a server that never answers does not hold up the status line'); hung.close();
  const big = JSON.stringify({ x: 'é'.repeat(300000) });   // more than a pipe holds, with characters cut across chunks
  assert.strictEqual((await sh(wrapLine('cat'), inside, big)).out, big);
  for (const env of Object.values(where)) assert.deepStrictEqual(await sh(wrapLine(NO_LINE), env), { code: 0, out: '', err: '' }, 'no status line of your own: nothing is shown');
  // Only the two windows, the config folder and the counter are sent. Nothing about the session.
  assert.ok(got.length); assert.strictEqual(got[0].auth, 'x');
  const sent = { id: 'w1-t1', type: 'limits', agent: 'claude', account: '~/.claude', seq: 2300, windows: [{ minutes: 300, used: 23.5, resetsAt: soon }, { minutes: 10080, used: 41.2, resetsAt: soon + 86400 }] };
  for (const g of got) assert.deepStrictEqual(g.body, sent);
  got.length = 0;
  await sh(wrapLine('cat'), inside, JSON.stringify({ cost: { total_api_duration_ms: 1700 }, rate_limits: CAPTURED }));
  assert.deepStrictEqual(got.pop().body, { ...sent, seq: 1700, windows: [{ minutes: 300, used: 12, resetsAt: 1800000000 }, { minutes: 10080, used: 34, resetsAt: 1800100000 }] });
  await sh(wrapLine('cat'), { ...inside, CLAUDE_CONFIG_DIR: path.join(home, '.claude-work') }); assert.strictEqual(got.pop().body.account, '~/.claude-work');
  for (const bad of ['', 'not json', 'null', '{}', '{"rate_limits":null}', '{"rate_limits":{"five_hour":{"used_percentage":"5","resets_at":1}}}']) assert.strictEqual((await sh(wrapLine('cat'), inside, bad)).out, bad);
  assert.deepStrictEqual(got, [], 'no reading, nothing sent');
  sink.close();
}

async function server() {
  const port = await free(), url = `http://127.0.0.1:${port}`;
  const srv = spawn(process.execPath, [path.join(__dirname, '..', 'server.js')], { env: { ...process.env, HOME: home, USERPROFILE: home, PORT: String(port), NO_TMUX: '1', NO_OPEN: '1', TD_APPROVAL_HOLD_MS: '8000' }, stdio: ['ignore', 'ignore', 'pipe'] });
  let srvErr = ''; srv.stderr.on('data', (d) => { srvErr += d; });
  try {
    const secretOf = () => { try { return fs.readFileSync(path.join(home, '.termdeck', 'token'), 'utf8').trim(); } catch { return ''; } };
    const open = async (id) => {
      for (let i = 0; i < 100; i++) {
        const b = await new Promise((ok) => {
          const ws = new WebSocket(`ws://127.0.0.1:${port}/?id=${id}`, { headers: { Origin: url, Cookie: 'td_token=' + secretOf() } });
          const msgs = []; ws.on('message', (raw) => msgs.push(JSON.parse(raw))); ws.on('open', () => ok({ ws, msgs })); ws.on('error', () => ok(null));
        });
        if (b) { assert.ok(await until(() => b.msgs.some((m) => m.type === 'attach'))); return b; }
        await sleep(100);
      }
      assert.fail('server did not start\n' + srvErr);
    };
    const a = await open('w1-t1'), b = await open('w2-t1');
    const post = (body, id = 'w1-t1', auth = hookAuth(secretOf(), id)) => fetch(url + '/api/agent-events', { method: 'POST', headers: { 'Content-Type': 'application/json', ...(auth ? { 'X-TD-Hook-Auth': auth } : {}) }, body: JSON.stringify({ id, agent: 'claude', ...body }) });
    const reading = (used, seq, extra) => ({ type: 'limits', account: '~/.claude', seq, windows: [{ minutes: 300, used, resetsAt: soon }], ...extra });
    const got = (t) => t.msgs.filter((m) => m.type === 'limits').map((m) => m.reading.windows[0].used);
    const list = async () => (await fetch(url + '/api/limits', { headers: { Origin: url, Cookie: 'td_token=' + secretOf() } })).json();
    assert.deepStrictEqual(await list(), []);

    // A request that waits for a click stays held, and the terminal is not marked by a reading.
    let answer = null;
    const held = post({ type: 'permission_request', tool: 'Bash', wait: true, command: 'npm test', detail: 'npm test', cwd: home }).then(async (r) => { answer = await r.json(); });
    const req = await until(() => a.msgs.find((m) => m.type === 'agent' && m.event.reqId)?.event); assert.ok(req);
    assert.strictEqual((await post(reading(20, 1))).status, 204);
    assert.ok(await until(() => got(a).length && got(b).length), 'every terminal hears of it');
    await sleep(200);
    assert.strictEqual(answer, null, 'still held');
    assert.ok(!a.msgs.some((m) => m.type === 'approval' || (m.type === 'agent' && m.event.type === 'limits')));
    a.ws.send(JSON.stringify({ type: 'approve', reqId: req.reqId, decision: 'allow' })); await held; assert.strictEqual(answer.decision, 'allow');

    // An idle terminal repeats its old numbers: they must not replace newer ones from another terminal.
    await post(reading(35, 1), 'w2-t1'); await post(reading(20, 1)); await post(reading(35, 2)); await sleep(200);
    assert.deepStrictEqual(got(a), [20, 35], 'repeated and unchanged readings are not sent again');
    const [r] = await list(); assert.deepStrictEqual({ ...r, at: 0 }, { agent: 'claude', account: '~/.claude', windows: [{ minutes: 300, used: 35, resetsAt: soon * 1000 }], at: 0 });
    await post(reading(140, 3, { account: '~/.claude-work' })); assert.deepStrictEqual((await list()).map((x) => [x.account, x.windows[0].used]), [['~/.claude', 35], ['~/.claude-work', 100]]);

    // This terminal's own hook only, and only plausible numbers.
    for (const auth of ['', 'wrong', hookAuth(secretOf(), 'w2-t1')]) assert.strictEqual((await post(reading(99, 9), 'w1-t1', auth)).status, 403);
    const w = { minutes: 300, used: 5, resetsAt: soon };
    for (const windows of [undefined, 'x', [], [null], [{ ...w, used: '5' }], [{ ...w, used: -1 }], [{ ...w, minutes: 0 }], [{ ...w, minutes: 1.5 }], [{ ...w, resetsAt: soon - 7200 }], [{ ...w, resetsAt: soon + 864000 }]]) assert.strictEqual((await post(reading(0, 9, { windows }))).status, 400, JSON.stringify(windows));
    assert.strictEqual((await post(reading(5, 9, { account: '' }))).status, 400);
    assert.strictEqual((await fetch(url + '/api/limits')).status, 401);
    assert.strictEqual((await list()).length, 2);
    a.ws.close(); b.ws.close();
  } finally { srv.kill(); }
}

(async () => {
  try {
    if (process.platform !== 'win32') await wrapper();   // the status line reader is not offered there
    await server();
    console.log('limits.test: ok');
  } catch (e) { console.error(e); process.exitCode = 1; }
  try { fs.rmSync(home, { recursive: true, force: true }); } catch {}
  process.exit();
})();
