// node scripts/tmux-env.test.js — every shell in tmux gets its own TD_ID, TD_URL, TD_HOOK and TD_HOOK_AUTH, and the
// credential is in no process's arguments (`ps` shows those to every user) nor in the tmux server's global environment,
// where other sessions would inherit it. Own tmux socket and throwaway HOME. Skips where tmux is missing or older than 3.2.
const assert = require('assert');
const fs = require('fs');
const net = require('net');
const os = require('os');
const path = require('path');
const { spawn, execFileSync } = require('child_process');
const WebSocket = require('ws');
const { hookAuth } = require('./access');

const ver = process.platform !== 'win32' && (() => { try { return /(\d+)\.(\d+)/.exec(execFileSync('tmux', ['-V']).toString()); } catch { return null; } })();
if (!ver || +ver[1] < 3 || (+ver[1] === 3 && +ver[2] < 2)) { console.log('tmux-env.test: skipped (needs tmux >= 3.2)'); process.exit(0); }

const home = fs.mkdtempSync(path.join(os.tmpdir(), 'td-tmuxenv-'));
const tmuxDir = fs.mkdtempSync(path.join(os.tmpdir(), 'td-tmuxenv-sock-'));
const env = { ...process.env, HOME: home, TMUX_TMPDIR: tmuxDir, NO_OPEN: '1', SHELL: '/bin/bash' };
for (const k of Object.keys(env)) if (/^(TD_.*|NO_TMUX|TMUX|TMUX_PANE)$/.test(k)) delete env[k];   // this test may run inside termdeck
const tmux = (...a) => { try { return execFileSync('tmux', a, { env, stdio: ['ignore', 'pipe', 'ignore'] }).toString(); } catch { return ''; } };
const free = () => new Promise((ok) => { const s = net.createServer().listen(0, '127.0.0.1', () => { const p = s.address().port; s.close(() => ok(p)); }); });
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const until = async (fn, ms = 8000) => { for (let t = 0; t < ms; t += 50) { const v = fn(); if (v) return v; await sleep(50); } return null; };
const HOOK = path.join(__dirname, 'td-hook.js');

let srv = null;
const cleanup = (code) => {
  tmux('kill-server');
  const end = () => { fs.rmSync(home, { recursive: true, force: true }); fs.rmSync(tmuxDir, { recursive: true, force: true }); process.exit(code); };
  if (srv && srv.exitCode === null) { srv.once('exit', end); srv.kill(); } else end();
};
setTimeout(() => { console.error('tmux-env.test: timed out'); cleanup(1); }, 50000).unref();

(async () => {
  let port;
  const secret = () => { try { return fs.readFileSync(path.join(home, '.termdeck', 'token'), 'utf8').trim(); } catch { return ''; } };
  const start = async () => { port = await free(); srv = spawn(process.execPath, [path.join(__dirname, '..', 'server.js')], { env: { ...env, PORT: String(port) }, stdio: 'ignore' }); };
  const open = async (id) => {
    for (let i = 0; i < 100; i++) {
      const c = await new Promise((ok) => {
        const ws = new WebSocket(`ws://127.0.0.1:${port}/?id=${id}&cols=200&rows=30`, { headers: { Origin: `http://127.0.0.1:${port}`, Cookie: 'td_token=' + secret() } });
        const msgs = []; ws.on('message', (raw) => msgs.push(JSON.parse(raw)));
        ws.on('open', () => ok({ ws, msgs })); ws.on('error', () => ok(null)); ws.on('unexpected-response', () => ok(null));
      });
      if (c) { assert.ok(await until(() => tmux('list-sessions', '-F', '#{session_name}').split('\n').includes('td_' + id)), 'tmux session started'); return c; }
      await sleep(100);
    }
    throw new Error('server did not start');
  };
  // What a process started in `target` gets, read by a program in a new window: the shell's own variables can't hide a wrong one.
  const envIn = async (target) => {
    const f = path.join(home, 'env-' + Math.random().toString(36).slice(2));
    tmux('new-window', '-d', '-t', target, `env > '${f}.tmp'; mv '${f}.tmp' '${f}'`);
    assert.ok(await until(() => fs.existsSync(f)), 'environment read in ' + target);
    return fs.readFileSync(f, 'utf8').split('\n').filter((l) => /^TD_(ID|URL|HOOK|HOOK_AUTH)=/.test(l)).sort();
  };
  const expected = (id) => ['TD_ID=' + id, 'TD_URL=http://127.0.0.1:' + port, 'TD_HOOK=' + HOOK, 'TD_HOOK_AUTH=' + hookAuth(secret(), id)].sort();
  const argsOf = () => execFileSync('ps', ['-A', '-ww', '-o', 'args=']).toString();
  const ids = ['a', 'b', 'c', 'd'].map((x) => `env${Date.now()}${x}`);
  const checkAll = async (when) => {
    for (const id of ids) {
      assert.ok(!argsOf().includes(hookAuth(secret(), id)), `${when}: the credential of ${id} is in a process's arguments`);
      assert.deepStrictEqual(await envIn(`=td_${id}:`), expected(id), when);
    }
    assert.ok(!/^-?TD_/m.test(tmux('show-environment', '-g')), when + ': nothing in the global environment');
    assert.ok(!/TD_/.test(tmux('show-options', '-g', 'update-environment')), when + ': the tmux option is as it was');
  };
  try {
    await start(); await (await open('warmup')).ws.close();             // starts termdeck and the tmux server
    tmux('kill-server'); await until(() => !tmux('list-sessions'));
    const first = await open(ids[0]);                                   // this one starts the tmux server, which keeps its arguments and environment
    const rest = await Promise.all(ids.slice(1).map(open));             // at once, like a layout restore
    await checkAll('new');

    // The first shell of a session, not only later windows.
    first.ws.send(JSON.stringify({ type: 'input', data: 'echo "GOT=$TD_ID/$TD_HOOK_AUTH/"\r' }));
    const out = () => first.msgs.filter((m) => m.type === 'output').map((m) => m.data).join('');
    assert.ok(await until(() => out().includes(`GOT=${ids[0]}/${hookAuth(secret(), ids[0])}/`)), 'the shell has its own credential');

    tmux('new-session', '-d', '-s', 'mine');                            // your own session on the same tmux server
    assert.deepStrictEqual(await envIn('=mine:'), [], 'other tmux sessions get none of it');

    // What an older termdeck left in the global environment goes away with the next terminal, and a reattached session
    // learns the address of the server it is on now.
    tmux('set-environment', '-g', 'TD_HOOK_AUTH', 'left-over');
    for (const c of [first, ...rest]) c.ws.terminate();
    await new Promise((r) => { srv.once('exit', r); srv.kill('SIGKILL'); });
    await start(); await open(ids[0]); await Promise.all(ids.slice(1).map(open));
    await until(() => tmux('show-environment', '-t', `=td_${ids[3]}`).includes(`:${port}`));
    await checkAll('reattached');
    console.log('tmux-env.test: ok');
    cleanup(0);
  } catch (e) { console.error(e); cleanup(1); }
})();
