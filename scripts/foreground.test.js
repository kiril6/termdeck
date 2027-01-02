// node scripts/foreground.test.js — what a loop in the browser relies on (#233), against a real server: whether a shell or a
// program is in the foreground (raw and, where installed, under tmux), and which agent events the server calls trusted.
const assert = require('assert');
const fs = require('fs');
const net = require('net');
const os = require('os');
const path = require('path');
const { spawn, execFileSync } = require('child_process');
const WebSocket = require('ws');
const { hookAuth } = require('./access');

if (process.platform === 'win32') { console.log('foreground.test: skipped (no foreground check on Windows)'); process.exit(0); }
const hasTmux = (() => { try { execFileSync('tmux', ['-V'], { stdio: 'ignore' }); return true; } catch { return false; } })();
const free = () => new Promise((ok) => { const s = net.createServer().listen(0, '127.0.0.1', () => { const p = s.address().port; s.close(() => ok(p)); }); });
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const until = async (fn, ms = 10000) => { for (let t = 0; t < ms; t += 50) { const v = fn(); if (v) return v; await sleep(50); } return null; };
setTimeout(() => { console.error('foreground.test: timed out'); process.exit(1); }, 90000).unref();

async function check(tmux) {
  const home = fs.mkdtempSync(path.join(os.tmpdir(), 'td-fg-')), sock = fs.mkdtempSync(path.join(os.tmpdir(), 'td-fg-sock-'));
  const port = await free(), url = `http://127.0.0.1:${port}`, id = 'fg' + Date.now();
  const env = { ...process.env, HOME: home, TMUX_TMPDIR: sock, PORT: String(port), NO_OPEN: '1', SHELL: '/bin/bash' };
  delete env.TMUX; delete env.NO_TMUX; if (!tmux) env.NO_TMUX = '1';
  const srv = spawn(process.execPath, [path.join(__dirname, '..', 'server.js')], { env, stdio: 'ignore' });
  const secret = () => { try { return fs.readFileSync(path.join(home, '.termdeck', 'token'), 'utf8').trim(); } catch { return ''; } };
  const connect = async () => {
    for (let i = 0; i < 100; i++) {
      const c = await new Promise((ok) => {
        const ws = new WebSocket(`ws://127.0.0.1:${port}/?id=${id}`, { headers: { Origin: url, Cookie: 'td_token=' + secret() } });
        const msgs = []; ws.on('message', (raw) => msgs.push(JSON.parse(raw)));
        ws.on('open', () => ok({ ws, msgs })); ws.on('error', () => ok(null));
      });
      if (c) return c;
      await sleep(100);
    }
    throw new Error('server did not start');
  };
  const fg = (c) => c.msgs.filter((m) => m.type === 'fg').map((m) => m.shell);
  const input = (c, data) => c.ws.send(JSON.stringify({ type: 'input', data }));
  try {
    let c = await connect();
    assert.ok(await until(() => fg(c).at(-1) === true), 'a new terminal is at its shell');
    input(c, 'sleep 300\r');
    assert.ok(await until(() => fg(c).at(-1) === false), 'a program took over');
    const n = fg(c).length;
    await sleep(3500);
    assert.strictEqual(fg(c).length, n, 'sent on change, not on every poll');
    c.ws.send(JSON.stringify({ type: 'cwd' }));
    assert.ok(await until(() => fg(c).length === n + 1, 3000), 'asked for: answered, also without a change');
    assert.strictEqual(fg(c).at(-1), false);
    c.ws.close(); c = await connect();
    assert.ok(await until(() => fg(c).at(-1) === false), 'a reconnected browser is told again');
    input(c, '\x03');
    assert.ok(await until(() => fg(c).at(-1) === true), 'the program ended');

    // Only the terminal's own hook and a signed-in browser are trusted; another local program is not, whatever it claims.
    const post = (headers, body) => fetch(url + '/api/agent-events', { method: 'POST', headers: { 'Content-Type': 'application/json', ...headers }, body: JSON.stringify({ id, agent: 'claude', type: 'stop', ...body }) });
    const event = async (...a) => { const k = c.msgs.length; await post(...a); const m = await until(() => c.msgs.slice(k).find((x) => x.type === 'agent'), 3000); return (m?.event || m)?.trusted; };
    assert.strictEqual(await event({ 'X-TD-Hook-Auth': hookAuth(secret(), id) }), true);
    assert.strictEqual(await event({ Origin: url, Cookie: 'td_token=' + secret() }), true);
    assert.strictEqual(await event({}, { trusted: true }), false);
    input(c, 'exit\r'); await sleep(200); c.ws.close();
  } finally {
    await new Promise((ok) => { srv.once('exit', ok); srv.kill(); });
    if (tmux) try { execFileSync('tmux', ['kill-server'], { env, stdio: 'ignore' }); } catch {}
    for (const d of [home, sock]) fs.rmSync(d, { recursive: true, force: true });
  }
}

(async () => {
  try { await check(false); if (hasTmux) await check(true); } catch (e) { console.error(e); process.exit(1); }
  console.log('foreground.test: ok' + (hasTmux ? '' : ' (tmux skipped: not installed)')); process.exit(0);
})();
