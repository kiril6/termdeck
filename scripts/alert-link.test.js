// node scripts/alert-link.test.js — the phone alert (TD_NOTIFY_URL) carries nothing its sender can choose: the link comes
// from the server's own address or from the remote address a signed-in browser last used, never from the event's request
// headers, and an event without the terminal's own credential adds no text. Plus the Host check behind every /api route.
const assert = require('assert');
const fs = require('fs');
const http = require('http');
const net = require('net');
const os = require('os');
const path = require('path');
const { spawn } = require('child_process');
const WebSocket = require('ws');
const { hookAuth } = require('./access');

const home = fs.mkdtempSync(path.join(os.tmpdir(), 'td-alert-'));
const free = () => new Promise((ok) => { const s = net.createServer().listen(0, '127.0.0.1', () => { const p = s.address().port; s.close(() => ok(p)); }); });
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const until = async (fn, ms = 8000) => { for (let t = 0; t < ms; t += 50) { const v = fn(); if (v) return v; await sleep(50); } return null; };

(async () => {
  const alerts = [];
  const sink = http.createServer((req, res) => { let b = ''; req.on('data', (c) => { b += c; }).on('end', () => { alerts.push({ click: req.headers.click, raw: b, body: JSON.parse(b) }); res.end(); }); });
  await new Promise((ok) => sink.listen(0, '127.0.0.1', ok));
  const port = await free(), local = `http://127.0.0.1:${port}`, remote = 'https://box.example:8443';
  const srv = spawn(process.execPath, [path.join(__dirname, '..', 'server.js')], {
    env: { ...process.env, HOME: home, USERPROFILE: home, PORT: String(port), HOST: '127.0.0.1', NO_TMUX: '1', NO_OPEN: '1', TD_ALLOWED_HOSTS: 'box.example',
      TD_NOTIFY_URL: `http://127.0.0.1:${sink.address().port}/`, TD_NOTIFY_EVENTS: 'permission_request', TD_NOTIFY_DETAIL: '1' },
    stdio: ['ignore', 'pipe', 'ignore'] });
  const done = (code) => { srv.once('exit', () => { fs.rmSync(home, { recursive: true, force: true }); process.exit(code); }); sink.close(); srv.kill(); };
  setTimeout(() => { console.error('alert-link.test: timed out'); done(1); }, 30000).unref();
  try {
    let log = ''; srv.stdout.on('data', (d) => { log += d; });
    const token = (await until(() => /\?t=(\w+)/.exec(log)))?.[1];
    assert.ok(token, 'server did not start');
    const secret = fs.readFileSync(path.join(home, '.termdeck', 'token'), 'utf8').trim();
    const open = (id, origin, cookie = 'td_token=' + token) => new Promise((ok) => {
      const ws = new WebSocket(`ws://127.0.0.1:${port}/?id=${id}`, { headers: { Origin: origin, Host: new URL(origin).host, Cookie: cookie } });
      ws.on('message', (raw) => { if (JSON.parse(raw).type === 'attach') ok(true); });
      ws.on('unexpected-response', (_q, res) => ok(res.statusCode)); ws.on('error', () => ok(0));
    });
    // http.request, not fetch: fetch refuses to set Host.
    const event = (id, headers = {}, extra = {}) => new Promise((ok, no) => {
      const r = http.request({ host: '127.0.0.1', port, path: '/api/agent-events', method: 'POST', headers: { 'Content-Type': 'application/json', ...headers } }, (res) => { res.resume(); res.on('end', () => ok(res.statusCode)); });
      r.on('error', no); r.end(JSON.stringify({ id, type: 'permission_request', agent: 'claude', ...extra }));
    });
    // A new terminal per case: one alert per terminal and event type per minute.
    const alertFor = (id) => until(() => alerts.find((a) => a.raw.includes(`#t=${id}"`)));
    const own = (id) => ({ 'X-TD-Hook-Auth': hookAuth(secret, id) });

    // Only local browsers so far: the server's own address, whatever the headers say.
    for (const [id, headers] of Object.entries({
      plain: {}, proto: { 'X-Forwarded-Proto': 'https://evil.example/?' }, script: { 'X-Forwarded-Proto': 'javascript' }, otherport: { Host: '127.0.0.1:9' }, named: { Host: 'box.example' },
    })) {
      assert.strictEqual(await open(id, local), true);
      assert.strictEqual(await event(id, headers), 204);
      const a = await alertFor(id);
      assert.deepStrictEqual([a?.body.url, a?.click], [`${local}/#t=${id}`, `${local}/#t=${id}`], id);
    }

    // The Host check refuses what is not one plain host name, instead of taking the allowed name it finds further in.
    for (const Host of ['evil.example', 'evil.example://127.0.0.1', 'evil.example:99999', 'evil.example/://x', 'evil.example@127.0.0.1', '127.0.0.1/x']) assert.strictEqual(await event('plain', { Host }), 403, Host);

    // Untrusted: no text of the sender's. Trusted: the alert keeps its tool, session and detail.
    const text = { tool: 'https://evil.example/t', session: 'https://evil.example/s', detail: 'https://evil.example/d' };
    await open('untrusted', local); await event('untrusted', {}, text);
    const u = await alertFor('untrusted');
    assert.ok(u, 'an untrusted event still alerts'); assert.ok(!u.raw.includes('evil'), u.raw);
    await open('trusted', local); await event('trusted', own('trusted'), { tool: 'Bash', session: 's1', detail: 'npm test' });
    const t = await alertFor('trusted');
    assert.deepStrictEqual([t.body.tool, t.body.session, t.body.detail], ['Bash', 's1', 'npm test']);

    // Behind Tailscale Serve: hooks still post to the loopback address, but the link opens where the phone signed in.
    assert.strictEqual(await open('nocookie', remote, ''), 401);
    await open('before', local); await event('before', own('before'));
    assert.strictEqual((await alertFor('before')).body.url, `${local}/#t=before`, 'a browser that is not signed in changes nothing');
    assert.strictEqual(await open('phone', remote), true);
    await open('desk', local);                                          // back at the desk: the phone's address is still the useful one
    for (const id of ['phone', 'desk']) { await event(id, own(id)); assert.strictEqual((await alertFor(id))?.body.url, `${remote}/#t=${id}`); }
    console.log('alert-link.test: ok');
    done(0);
  } catch (e) { console.error(e); done(1); }
})();
