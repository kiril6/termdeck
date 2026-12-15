// node scripts/drops.test.js — files dropped on a terminal (#283): saved under a safe name in that terminal's own folder,
// refused when too large or sent to anything but a live, writable terminal, and gone when the terminal closes.
const assert = require('assert');
const fs = require('fs');
const net = require('net');
const os = require('os');
const path = require('path');
const http = require('http');
const { spawn } = require('child_process');
const WebSocket = require('ws');

const home = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'td-drops-')));
process.env.HOME = process.env.USERPROFILE = home;                    // before drops.js works out its folder
const { safeName, sweepDrops, removeDrops, DROPS, MAX_FILE } = require('./drops');
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const until = async (fn, ms = 5000) => { for (let t = 0; t < ms; t += 25) { if (fn()) return true; await sleep(25); } return false; };
const free = () => new Promise((ok) => { const s = net.createServer().listen(0, '127.0.0.1', () => { const p = s.address().port; s.close(() => ok(p)); }); });
const files = (id) => { try { return fs.readdirSync(path.join(DROPS, id)); } catch { return null; } };

let srv;
process.on('exit', () => { try { srv.kill(); } catch {} });
(async () => {
  for (const [name, want] of [['shot.PNG', /^shot-[0-9a-f]{8}\.png$/], ['../../etc/passwd', /^etc-passwd-[0-9a-f]{8}$/], ["a'; rm -rf ~ #.txt", /^a-rm-rf-[0-9a-f]{8}\.txt$/],
    ['.env', /^file-[0-9a-f]{8}\.env$/], ['-rf', /^rf-[0-9a-f]{8}$/], ['x.p$(id)', /^x-p-id-[0-9a-f]{8}$/], ['Übersicht 3.csv', /^Ubersicht-3-[0-9a-f]{8}\.csv$/],
    ['a\nb\x1b[201~.md', /^a-b-201-[0-9a-f]{8}\.md$/], ['', /^file-[0-9a-f]{8}$/], ['日本.jpg', /^file-[0-9a-f]{8}\.jpg$/], ['x'.repeat(9000) + '.log', /^x{40}-[0-9a-f]{8}\.log$/]])
    assert.match(safeName(name), want, JSON.stringify(name.slice(0, 40)));

  const port = await free(), origin = `http://127.0.0.1:${port}`;
  srv = spawn(process.execPath, [path.join(__dirname, '..', 'server.js')], { env: { ...process.env, PORT: String(port), NO_OPEN: '1', NO_TMUX: '1' }, stdio: 'ignore' });
  let cookie = '';
  assert.ok(await until(() => { try { return cookie = 'td_token=' + fs.readFileSync(path.join(home, '.termdeck', 'token'), 'utf8').trim(); } catch { return false; } }, 15000));
  const open = async (id, extra = '') => {
    for (let i = 0; i < 100; i++, await sleep(100)) {
      const ws = new WebSocket(`ws://127.0.0.1:${port}/?id=${id}${extra}`, { headers: { Origin: origin, Cookie: cookie } });
      if (await new Promise((ok) => { ws.on('message', (m) => { if (JSON.parse(m).type === 'attach') ok(true); }); ws.on('error', () => ok(false)); })) return ws;
    }
    throw new Error('server did not start');
  };
  const post = (id, name, body, headers = {}) => new Promise((ok, no) => {
    const q = http.request({ host: '127.0.0.1', port, method: 'POST', path: '/api/drop?' + new URLSearchParams({ id, name }), headers: { Origin: origin, Cookie: cookie, 'Content-Type': 'application/octet-stream', ...(body === null ? {} : { 'Content-Length': body.length }), ...headers } },
      (res) => { let b = ''; res.on('data', (d) => { b += d; }); res.on('end', () => { let j = {}; try { j = JSON.parse(b); } catch {} ok({ status: res.statusCode, ...j }); }); });
    q.on('error', no); if (body === null) { q.write('chunk'); q.end(); } else if (Buffer.isBuffer(body)) q.end(body); else q.flushHeaders();
  });

  const ws = await open('w1-t1'), other = await open('w2-t1'), log = await open('w3-t1', '&log=1');
  const bytes = Buffer.from([0, 1, 2, 255, 10, 13]);
  const a = await post('w1-t1', 'my shot.png', bytes);
  assert.strictEqual(a.status, 200);
  assert.strictEqual(path.dirname(a.path), path.join(DROPS, 'w1-t1'));
  assert.ok(fs.readFileSync(a.path).equals(bytes), 'byte for byte');
  if (process.platform !== 'win32') {
    assert.strictEqual(fs.statSync(a.path).mode & 0o777, 0o600, 'only you can read it, nobody can run it');
    assert.strictEqual(fs.statSync(path.dirname(a.path)).mode & 0o777, 0o700);
  }
  const json = await post('w1-t1', 'data.json', Buffer.from('{"a":1}'));
  assert.strictEqual(fs.readFileSync(json.path, 'utf8'), '{"a":1}');
  assert.notStrictEqual((await post('w1-t1', 'my shot.png', bytes)).path, a.path, 'the same name twice: two files');
  assert.strictEqual((await post('w1-t1', 'empty', Buffer.alloc(0))).status, 200);
  assert.strictEqual((await post('w2-t1', 'b.txt', bytes)).status, 200);

  // ── refused, and nothing written ──
  const before = files('w1-t1').length;
  for (const [why, want, ...args] of [
    ['unknown terminal', 404, 'nope', 'a', bytes], ['an id that leaves the folder', 404, '../x', 'a', bytes], ['no id', 404, '', 'a', bytes], ['read-only terminal', 403, 'w3-t1', 'a', bytes],
    ['too large', 413, 'w1-t1', 'a', {}, { 'Content-Length': MAX_FILE + 1 }], ['no size', 411, 'w1-t1', 'a', null], ['a form post', 415, 'w1-t1', 'a', bytes, { 'Content-Type': 'text/plain' }],
    ['not signed in', 401, 'w1-t1', 'a', bytes, { Cookie: '' }], ['another site', 403, 'w1-t1', 'a', bytes, { Origin: 'http://evil.example' }],
  ]) assert.strictEqual((await post(...args)).status, want, why);
  assert.strictEqual(files('w1-t1').length, before); assert.strictEqual(files('w3-t1'), null); assert.ok(!fs.existsSync(path.join(DROPS, '..', 'x')));
  await new Promise((ok) => {                                         // the browser goes away half-way
    const q = http.request({ host: '127.0.0.1', port, method: 'POST', path: '/api/drop?id=w1-t1&name=half.bin', headers: { Origin: origin, Cookie: cookie, 'Content-Type': 'application/octet-stream', 'Content-Length': 1e6 } });
    q.on('error', ok); q.write(Buffer.alloc(1000)); until(() => files('w1-t1').length > before).then((seen) => { assert.ok(seen, 'streamed to disk as it arrives'); q.destroy(); });
  });
  assert.ok(await until(() => files('w1-t1').length === before), 'a half file is removed');

  // ── cleanup ──
  const old = (f, days) => { fs.mkdirSync(path.dirname(f), { recursive: true }); fs.writeFileSync(f, 'x'); const t = Date.now() / 1000 - days * 86400; fs.utimesSync(f, t, t); return f; };
  const stale = old(path.join(DROPS, 'gone', 'a.txt'), 8), fresh = old(path.join(DROPS, 'kept', 'a.txt'), 6), outside = old(path.join(home, 'mine', 'a.txt'), 30);
  if (process.platform !== 'win32') fs.symlinkSync(path.dirname(outside), path.join(DROPS, 'link'));
  await sweepDrops();
  assert.ok(!fs.existsSync(path.dirname(stale)), 'older than a week: gone with its folder');
  assert.ok(fs.existsSync(fresh) && fs.existsSync(a.path) && fs.existsSync(outside), 'newer files, and anything outside, stay');
  ws.close(); await sleep(300);
  assert.ok(fs.existsSync(a.path), 'a closed browser is not a closed terminal');
  (await open('w1-t1')).send(JSON.stringify({ type: 'kill' }));
  assert.ok(await until(() => files('w1-t1') === null), 'closing the terminal removes its files');
  assert.ok(files('w2-t1').length, 'and no other terminal\'s');
  other.close(); log.close();
  const r = await fetch(`${origin}/api/session-kill`, { method: 'POST', headers: { Origin: origin, Cookie: cookie, 'Content-Type': 'application/json' }, body: JSON.stringify({ id: 'w2-t1' }) });
  assert.ok(r.ok && await until(() => files('w2-t1') === null), 'closed without its socket too');
  removeDrops('..'); await sleep(100); assert.ok(fs.existsSync(path.join(home, '.termdeck', 'token')), 'an id can never name another folder');
  console.log('drops.test: ok');
})().then(() => 0, (e) => { console.error(e); return 1; }).then((code) => {
  const end = () => { fs.rmSync(home, { recursive: true, force: true }); process.exit(code); };
  if (srv && srv.exitCode === null) { srv.once('exit', end); srv.kill(); } else end();
});
