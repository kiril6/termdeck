// node scripts/tmux.test.js — durable sessions: with tmux, a shell survives the SERVER restarting (not just a browser
// refresh) — same process, same shell state, output replayed — and closing it ends the tmux session. Own tmux socket
// (TMUX_TMPDIR) and throwaway HOME, so it never touches your real sessions. Skips where tmux isn't installed.
const assert = require('assert');
const fs = require('fs');
const net = require('net');
const os = require('os');
const path = require('path');
const http = require('http');
const { spawn, execFileSync } = require('child_process');
const WebSocket = require('ws');

const hasTmux = process.platform !== 'win32' && (() => { try { execFileSync('tmux', ['-V'], { stdio: 'ignore' }); return true; } catch { return false; } })();
if (!hasTmux) { console.log('tmux.test: skipped (tmux not installed)'); process.exit(0); }

const home = fs.mkdtempSync(path.join(os.tmpdir(), 'td-tmux-'));
const tmuxDir = fs.mkdtempSync(path.join(os.tmpdir(), 'td-tmux-sock-'));
const env = { ...process.env, HOME: home, TMUX_TMPDIR: tmuxDir, NO_OPEN: '1', SHELL: '/bin/bash' };
delete env.NO_TMUX; delete env.TMUX;
for (const k of Object.keys(env)) if (/^(LANG|LC_.*)$/.test(k)) delete env[k];   // no locale, like a server started at login
const tmux = (...a) => { try { return execFileSync('tmux', a, { env, stdio: ['ignore', 'pipe', 'ignore'] }).toString(); } catch { return ''; } };
const free = () => new Promise((ok) => { const s = net.createServer().listen(0, '127.0.0.1', () => { const p = s.address().port; s.close(() => ok(p)); }); });
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const until = async (fn, ms = 8000) => { for (let t = 0; t < ms; t += 50) { if (fn()) return true; await sleep(50); } return false; };

let srv = null;
const cleanup = (code) => {
  tmux('kill-server');
  const end = () => { fs.rmSync(home, { recursive: true, force: true }); fs.rmSync(tmuxDir, { recursive: true, force: true }); process.exit(code); };
  if (srv && srv.exitCode === null) { srv.once('exit', end); srv.kill(); } else end();
};
setTimeout(() => { console.error('tmux.test: timed out'); cleanup(1); }, 60000).unref();

(async () => {
  const port = await free(), id = 'tmuxtest' + Date.now();
  const start = (extra) => { srv = spawn(process.execPath, [path.join(__dirname, '..', 'server.js')], { env: { ...env, ...extra, PORT: String(port) }, stdio: 'ignore' }); };
  const connect = async (cid = id) => {
    for (let i = 0; i < 100; i++) {
      let secret = ''; try { secret = fs.readFileSync(path.join(home, '.termdeck', 'token'), 'utf8').trim(); } catch {}
      const c = await new Promise((ok) => {
        const ws = new WebSocket(`ws://127.0.0.1:${port}/?id=${cid}&cols=100&rows=30`, { headers: { Origin: `http://127.0.0.1:${port}`, Cookie: 'td_token=' + secret } });
        const msgs = []; ws.on('message', (raw) => msgs.push(JSON.parse(raw)));
        ws.on('open', () => ok({ ws, msgs })); ws.on('error', () => ok(null)); ws.on('unexpected-response', () => ok(null));
      });
      if (c) return c;
      await sleep(100);
    }
    throw new Error('server did not start');
  };
  const out = (c) => c.msgs.filter((m) => m.type === 'output').map((m) => m.data).join('');
  try {
    start();
    let c = await connect();
    await until(() => c.msgs.some((m) => m.type === 'attach'));
    await sleep(500);
    c.ws.send(JSON.stringify({ type: 'input', data: 'MARK=durable-$((6*7)); echo PID=$$\r' }));
    assert.ok(await until(() => /PID=\d+/.test(out(c))), 'shell answered');
    const pid = /PID=(\d+)/.exec(out(c))[1];
    assert.match(tmux('list-sessions', '-F', '#{session_name}'), /^td_tmuxtest/m, 'the shell runs in a td_* tmux session');

    // Without a UTF-8 locale the tmux client would draw each of these as "_". Sent as octal: bash can't take them typed here.
    c.ws.send(JSON.stringify({ type: 'input', data: "printf 'caf\\303\\251 \\342\\234\\263\\n'\r" }));
    assert.ok(await until(() => out(c).includes('café ✳')), 'non-ASCII output arrives as it was printed');

    // `cd` is followed: the server polls tmux for the active pane's directory and pushes {type:'cwd'}.
    const sub = path.join(home, 'sub dir'); fs.mkdirSync(sub);
    c.ws.send(JSON.stringify({ type: 'input', data: `cd '${sub}'\r` }));
    assert.ok(await until(() => c.msgs.some((m) => m.type === 'cwd' && m.cwd === fs.realpathSync(sub))), 'cwd change reported');

    // #22/#309: tmux itself is on the alternate screen, so the browser is told per poll whether a program INSIDE the pane is
    // (vim, less): {type:'alt', on}. false at the prompt, true once something enters the alternate screen, false after it leaves.
    const alt = () => c.msgs.filter((m) => m.type === 'alt').map((m) => m.on).pop();
    assert.ok(await until(() => alt() === false), 'alt:false at the prompt');
    c.ws.send(JSON.stringify({ type: 'input', data: "printf '\\033[?1049h'; sleep 4; printf '\\033[?1049l'\r" }));
    assert.ok(await until(() => alt() === true), 'alt:true while a full-screen program is open');
    assert.ok(await until(() => alt() === false, 12000), 'alt:false after it left');

    // #285: tmux keeps the terminal title for itself, so the same poll reports it, whole: accents, double spaces and "//" too.
    // A title can't pass for the folder.
    const title = () => c.msgs.filter((m) => m.type === 'alt').map((m) => m.title).pop();
    const cwds = c.msgs.filter((m) => m.type === 'cwd').length;
    fs.writeFileSync(path.join(home, 'title.sh'), "printf '\\033]0;✳ café — 日本  a//etc\\007'; sleep 3; printf '\\033]0;\\007'\n");   // a file: bash without a UTF-8 locale mangles typed accents
    c.ws.send(JSON.stringify({ type: 'input', data: `sh '${home}/title.sh'\r` }));
    assert.ok(await until(() => title() === '✳ café — 日本  a//etc'), 'the title is reported: ' + title());
    assert.ok(await until(() => title() === '', 12000), 'and that it was cleared');
    assert.strictEqual(c.msgs.filter((m) => m.type === 'cwd').length, cwds, 'the folder did not change');

    // #34: with the snippet from docs/shell-integration.md the folder is read right after each `cd`, not at the next 1.5 s
    // poll. Six in a row would take at least five polls (7.5 s) without it.
    const doc = fs.readFileSync(path.join(__dirname, '..', 'docs', 'shell-integration.md'), 'utf8');
    const snippet = /```bash\n([\s\S]*?)```/.exec(doc)[1];
    fs.writeFileSync(path.join(home, 'td-snippet.sh'), snippet);
    c.ws.send(JSON.stringify({ type: 'input', data: `. '${home}/td-snippet.sh'\r` }));
    await sleep(500);
    const t0 = Date.now();
    for (const d of [home, sub, home, sub, home, sub]) {
      const n = c.msgs.length;
      c.ws.send(JSON.stringify({ type: 'input', data: `cd '${d}'\r` }));
      const cut = () => c.msgs.slice(n).filter((m) => m.type === 'output').map((m) => m.data).join('');
      assert.ok(await until(() => cut().includes('\x1b]7;\x07')), 'the snippet reports the change through tmux');
      c.ws.send(JSON.stringify({ type: 'cwd' }));                         // what the browser does when it sees the sequence
      assert.ok(await until(() => c.msgs.slice(n).some((m) => m.type === 'cwd' && m.cwd === fs.realpathSync(d))), 'folder reported');
    }
    assert.ok(Date.now() - t0 < 5000, `six folder changes were followed at once, took ${Date.now() - t0} ms`);
    for (const [cmd, code] of [['false', 1], ['true', 0], ['(exit 7)', 7]]) {   // #48: and the exit code of each command
      const n = c.msgs.length;
      c.ws.send(JSON.stringify({ type: 'input', data: cmd + '\r' }));
      assert.ok(await until(() => c.msgs.slice(n).some((m) => m.type === 'output' && m.data.includes(`\x1b]133;D;${code}\x07`))), `the snippet reports exit code ${code} through tmux`);
    }

    for (const seq of ['9;Build finished', '99;i=1:p=body;hello', '777;notify;Title;Body']) {   // #353: notifications, in the documented form
      const n = c.msgs.length;
      c.ws.send(JSON.stringify({ type: 'input', data: `printf '\\033Ptmux;\\033\\033]${seq}\\a\\033\\134'\r` }));
      assert.ok(await until(() => c.msgs.slice(n).some((m) => m.type === 'output' && m.data.includes(`\x1b]${seq}\x07`))), `OSC ${seq} arrives through tmux`);
    }

    // #351: tmux drops escape sequences it doesn't know, so the documented shield command is wrapped for tmux and termdeck
    // lets wrapped ones through. In its own windows only: another session on the same tmux server keeps the default.
    c.ws.send(JSON.stringify({ type: 'input', data: "printf '\\ePtmux;\\e\\e]7777;shield\\a\\e\\\\'\r" }));
    assert.ok(await until(() => out(c).includes('\x1b]7777;shield\x07')), 'the shield sequence reaches the browser through tmux');
    tmux('new-session', '-d', '-s', 'mine');
    assert.strictEqual(tmux('show-options', '-wv', '-t', '=mine:', 'allow-passthrough').trim(), '', 'other tmux sessions are left alone');
    tmux('kill-session', '-t', '=mine');

    // The server goes away (crash / restart); tmux keeps the shell.
    await new Promise((r) => { srv.once('exit', r); srv.kill('SIGKILL'); });
    start();
    c = await connect();
    assert.ok(await until(() => out(c).includes('PID=' + pid)), 'output from before the restart is shown again');
    c.ws.send(JSON.stringify({ type: 'input', data: 'echo "SAME=$$ $MARK"\r' }));
    assert.ok(await until(() => out(c).includes(`SAME=${pid} durable-42`)), 'same shell process and state after the restart');

    // #228: the browser holds only the rows on screen, so a search reads the rest from tmux: lines that scrolled away, a
    // wrapped line in one piece, and the shell's screen behind a full-screen program.
    const history = async (cid, cookie = 'td_token=' + fs.readFileSync(path.join(home, '.termdeck', 'token'), 'utf8').trim()) => {
      const res = await fetch(`http://127.0.0.1:${port}/api/history?id=${encodeURIComponent(cid)}`, { headers: { Origin: `http://127.0.0.1:${port}`, Cookie: cookie } });
      return { status: res.status, type: res.headers.get('content-type'), cache: res.headers.get('cache-control'), lines: (await res.text()).split('\n') };
    };
    c.ws.send(JSON.stringify({ type: 'input', data: 'for i in $(seq 1 300); do echo "row-$i"; done; printf "long-%0200d-end\\n" 7; echo all-printed-$((1+1))\r' }));
    assert.ok(await until(() => out(c).includes('all-printed-2')), 'the output was printed');
    let h = await history(id);
    assert.strictEqual(h.status, 200); assert.match(h.type, /^text\/plain/); assert.strictEqual(h.cache, 'no-store');
    assert.deepStrictEqual(h.lines.filter((l) => /^row-\d+$/.test(l)), Array.from({ length: 300 }, (_, i) => 'row-' + (i + 1)), 'every line is there once, in order');
    assert.ok(h.lines.includes('café ✳'), 'non-ASCII text is kept in the history');
    assert.ok(h.lines.includes('long-' + '7'.padStart(200, '0') + '-end'), 'a line wider than the window is one line');
    // Behind a full-screen program the shell's screen is kept apart from the history: still everything once, oldest first.
    const fullScreen = async (k, kid) => {
      k.ws.send(JSON.stringify({ type: 'input', data: "printf '\\033[?1049h\\033[Hfull-screen-program'; read -r _; printf '\\033[?1049l'\r" }));
      assert.ok(await until(() => tmux('display-message', '-p', '-t', '=td_' + kid + ':', '#{alternate_on}').trim() === '1' && out(k).includes('full-screen-program')), 'a full-screen program is open');
      const got = (await history(kid)).lines; k.ws.send(JSON.stringify({ type: 'input', data: '\r' }));
      return got.filter((l) => /^(row-\d+|all-printed-2|full-screen-program)$/.test(l));
    };
    assert.deepStrictEqual(await fullScreen(c, id), [...Array.from({ length: 300 }, (_, i) => 'row-' + (i + 1)), 'all-printed-2', 'full-screen-program']);
    const fresh = id + 'fresh', kf = await connect(fresh);              // nothing has scrolled away yet
    assert.ok(await until(() => tmux('list-sessions', '-F', '#{session_name}').split('\n').includes('td_' + fresh)), 'tmux session started');
    await sleep(500); kf.ws.send(JSON.stringify({ type: 'input', data: 'echo row-$((0+1))\r' })); await until(() => out(kf).includes('row-1'));
    assert.strictEqual(tmux('display-message', '-p', '-t', '=td_' + fresh + ':', '#{history_size}').trim(), '0');
    assert.deepStrictEqual(await fullScreen(kf, fresh), ['row-1', 'full-screen-program'], 'without a history nothing is doubled');
    kf.ws.send(JSON.stringify({ type: 'kill' }));
    // Only terminals this server has open, by their id: never another tmux session, and never without the sign-in cookie.
    tmux('new-session', '-d', '-s', 'td_private');
    for (const bad of ['private', 'td_private', '=td_private', '../x', '', id + 'x']) assert.strictEqual((await history(bad)).status, 204, `"${bad}" is not an open terminal`);
    tmux('kill-session', '-t', '=td_private');
    assert.ok((await history(id, 'td_token=wrong')).status >= 400, 'no history without the cookie');

    // Closing the terminal ends the tmux session too (killing only the client would leave it running).
    c.ws.send(JSON.stringify({ type: 'kill' }));
    assert.ok(await until(() => !/^td_tmuxtest/m.test(tmux('list-sessions', '-F', '#{session_name}')), 5000), 'tmux session ended');
    c.ws.close();

    // A window closed without its socket (#302): the HTTP kill ends the tmux session, live or not, and the orphan
    // sweep lists and kills sessions nothing owns — but only ones nothing is attached to.
    const secret = fs.readFileSync(path.join(home, '.termdeck', 'token'), 'utf8').trim();
    const api = (method, p, body) => new Promise((ok, no) => {
      const q = http.request({ host: '127.0.0.1', port, path: p, method, headers: { Origin: `http://127.0.0.1:${port}`, Cookie: 'td_token=' + secret, 'Content-Type': 'application/json' } },
        (res) => { let b = ''; res.on('data', (d) => { b += d; }); res.on('end', () => ok(JSON.parse(b))); });
      q.on('error', no); q.end(body ? JSON.stringify(body) : undefined);
    });
    const has = (name) => tmux('list-sessions', '-F', '#{session_name}').split('\n').includes(name);
    // 'attach' arrives while tmux is still starting: wait for the session itself.
    const open = async (cid) => { const k = await connect(cid); assert.ok(await until(() => has('td_' + cid)), 'tmux session started'); return k; };
    const restart = async () => { await new Promise((r) => { srv.once('exit', r); srv.kill('SIGKILL'); }); start(); await connect().then((k) => k.ws.close()); };
    const live = id + 'live', gone = id + 'gone', orph = id + 'orph';
    const kl = await open(live);
    assert.ok(has('td_' + live));
    assert.deepStrictEqual(await api('POST', '/api/session-kill', { id: live }), { ok: true });
    assert.ok(await until(() => !has('td_' + live), 5000), 'HTTP kill ends a live terminal and its tmux session');
    kl.ws.close();
    assert.deepStrictEqual(await api('POST', '/api/session-kill', { id: '../x' }), { ok: false }, 'an invalid id is refused');

    const kg = await open(gone), ko = await open(orph);
    kg.ws.close(); ko.ws.close(); await sleep(300);
    await restart();                                                    // tmux still has both; the server no longer knows them
    assert.ok(has('td_' + gone) && has('td_' + orph));
    assert.ok((await api('GET', '/api/orphans')).names.includes('td_' + orph), 'a detached session no terminal owns is listed');
    assert.deepStrictEqual(await api('POST', '/api/session-kill', { id: gone }), { ok: true });
    assert.ok(await until(() => !has('td_' + gone), 5000), 'HTTP kill ends a tmux session the server no longer holds');
    assert.deepStrictEqual((await api('POST', '/api/orphans/kill', { names: ['td_' + orph, 'td_notthere', 'other'] })).killed, ['td_' + orph], 'only real orphans are killed');
    assert.ok(await until(() => !has('td_' + orph), 5000), 'sweep ended the orphan');
    const ka = await open(id + 'att');                                  // attached: owned by a live terminal, never listed
    assert.ok(!(await api('GET', '/api/orphans')).names.includes('td_' + id + 'att'), 'an attached session is not an orphan');
    ka.ws.send(JSON.stringify({ type: 'kill' }));

    // #281: the browser is gone and the grace period has dropped the terminal, but its agent in tmux is still working.
    await new Promise((r) => { srv.once('exit', r); srv.kill('SIGKILL'); });
    start({ TD_GRACE_MS: '300' });
    const away = id + 'away', kw = await open(away);
    const hookEvent = async (type, auth = { 'x-td-hook-auth': require('./access').hookAuth(secret, away) }) => (await fetch(`http://127.0.0.1:${port}/api/agent-events`, { method: 'POST',
      body: JSON.stringify({ id: away, type, agent: 'claude' }), headers: { Origin: `http://127.0.0.1:${port}`, 'Content-Type': 'application/json', ...auth } })).status;
    const working = async () => (await api('GET', '/api/keep-awake')).count;
    assert.strictEqual(await hookEvent('tool_start'), 204);
    kw.ws.close(); await sleep(1500);
    assert.strictEqual(await working(), 1, 'dropping the terminal does not stop it counting');
    assert.strictEqual(await hookEvent('stop'), 404, 'the server no longer holds the terminal');
    assert.strictEqual(await working(), 0, 'but its events still count');
    assert.strictEqual(await hookEvent('tool_start', { Cookie: 'td_token=' + secret }), 404);
    assert.strictEqual(await working(), 0, 'the sign-in cookie alone adds no terminal');
    assert.strictEqual(await hookEvent('tool_start'), 404);
    assert.strictEqual(await working(), 1);
    await api('POST', '/api/session-kill', { id: away });
    assert.strictEqual(await working(), 0, 'closing it ends that');

    // A new id asks tmux first (async, #304): input sent right at 'open' is held, and two sockets racing share one shell.
    const early = id + 'early';
    const raw = () => new Promise((ok) => {
      const ws = new WebSocket(`ws://127.0.0.1:${port}/?id=${early}&cols=100&rows=30`, { headers: { Origin: `http://127.0.0.1:${port}`, Cookie: 'td_token=' + secret } });
      const msgs = []; ws.on('message', (m) => msgs.push(JSON.parse(m)));
      ws.on('open', () => { ws.send(JSON.stringify({ type: 'input', data: 'echo EARLY=$((6*7))\r' })); ok({ ws, msgs }); });
    });
    const [e1, e2] = await Promise.all([raw(), raw()]);
    assert.ok(await until(() => (out(e1) + out(e2)).includes('EARLY=42')), 'input sent at open reaches the shell');
    assert.strictEqual(tmux('list-sessions', '-F', '#{session_name}').split('\n').filter((n) => n === 'td_' + early).length, 1);
    assert.ok(await until(() => [e1, e2].filter((k) => k.msgs.some((m) => m.type === 'taken')).length === 1), 'one socket took over, one shell');
    for (const k of [e1, e2]) k.ws.send(JSON.stringify({ type: 'kill' }));
    console.log('tmux.test: ok');
    cleanup(0);
  } catch (e) { console.error(e); cleanup(1); }
})();
