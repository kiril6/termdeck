// node scripts/locale.test.js — a server without a locale (started at login) still gives its shells a UTF-8 one, in raw
// and tmux-backed terminals, and never replaces a locale that is set. Own tmux socket and throwaway HOME.
const assert = require('assert');
const fs = require('fs');
const net = require('net');
const os = require('os');
const path = require('path');
const { spawn, execFileSync } = require('child_process');
const WebSocket = require('ws');

const run = (cmd, args, env) => { try { return execFileSync(cmd, args, { env, stdio: ['ignore', 'pipe', 'ignore'] }).toString(); } catch { return ''; } };
const hasUtf8 = ['C.UTF-8', 'en_US.UTF-8'].some((l) => run('locale', ['charmap'], { ...process.env, LC_ALL: l }).trim() === 'UTF-8');
if (process.platform === 'win32' || !hasUtf8) { console.log('locale.test: skipped (no POSIX UTF-8 locale here)'); process.exit(0); }
const [, major, minor] = /(\d+)\.(\d+)/.exec(run('tmux', ['-V'])) || [];
const tmuxTakesEnv = +major > 3 || (+major === 3 && +minor >= 2);   // older tmux has no `new-session -e`

const home = fs.mkdtempSync(path.join(os.tmpdir(), 'td-locale-'));
const tmuxDir = fs.mkdtempSync(path.join(os.tmpdir(), 'td-locale-sock-'));
fs.writeFileSync(path.join(home, 'fileé'), '');
const bare = { ...process.env, HOME: home, TMUX_TMPDIR: tmuxDir, NO_OPEN: '1', SHELL: '/bin/bash', BASH_SILENCE_DEPRECATION_WARNING: '1' };
delete bare.NO_TMUX; delete bare.TMUX;
for (const k of Object.keys(bare)) if (/^(LANG|LC_.*)$/.test(k)) delete bare[k];

const free = () => new Promise((ok) => { const s = net.createServer().listen(0, '127.0.0.1', () => { const p = s.address().port; s.close(() => ok(p)); }); });
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const until = async (fn, ms = 8000) => { for (let t = 0; t < ms; t += 50) { if (fn()) return true; await sleep(50); } return false; };
let srv = null;
const cleanup = (code) => {
  run('tmux', ['kill-server'], bare);
  srv?.kill('SIGKILL');
  fs.rmSync(home, { recursive: true, force: true }); fs.rmSync(tmuxDir, { recursive: true, force: true });
  process.exit(code);
};
setTimeout(() => { console.error('locale.test: timed out'); cleanup(1); }, 60000).unref();

// Starts a server with `env`, types into one terminal and returns what the shell saw: its LANG, the typed text and `ls`.
// Read back from files, not the screen: what tmux draws is its own matter (`tmux -u`).
const read = (f) => { try { return fs.readFileSync(path.join(home, f), 'utf8').trim(); } catch { return ''; } };
async function shell(env) {
  const port = await free();
  srv = spawn(process.execPath, [path.join(__dirname, '..', 'server.js')], { env: { ...env, PORT: String(port) }, stdio: 'ignore' });
  const msgs = [], out = () => msgs.filter((m) => m.type === 'output').map((m) => m.data).join('');
  let ws = null;
  for (let i = 0; i < 100 && !ws; i++) {
    let secret = ''; try { secret = fs.readFileSync(path.join(home, '.termdeck', 'token'), 'utf8').trim(); } catch {}
    ws = await new Promise((ok) => {
      const s = new WebSocket(`ws://127.0.0.1:${port}/?id=loc${port}&cols=200&rows=30`, { headers: { Origin: `http://127.0.0.1:${port}`, Cookie: 'td_token=' + secret } });
      s.on('message', (raw) => msgs.push(JSON.parse(raw)));
      s.on('open', () => ok(s)); s.on('error', () => ok(null)); s.on('unexpected-response', () => ok(null));
    });
    if (!ws) await sleep(100);
  }
  assert.ok(ws && await until(() => out()), 'a shell started');
  await sleep(500);
  for (const f of ['ls.txt', 'typed.txt']) fs.rmSync(path.join(home, f), { force: true });
  ws.send(JSON.stringify({ type: 'input', data: 'ls -q -d file* >ls.txt; echo né✳ >typed.txt; echo "OUT$((1+1)) LANG=[$LANG] END"\r' }));   // -q: `?` as on screen
  assert.ok(await until(() => /OUT2 LANG=\[[^\]]*\] END/.test(out())), 'the shell answered: ' + out());
  const seen = { lang: /OUT2 LANG=\[([^\]]*)\] END/.exec(out())[1], typed: read('typed.txt'), ls: read('ls.txt') };
  ws.send(JSON.stringify({ type: 'kill' }));
  await sleep(300);
  ws.close();
  await new Promise((r) => { srv.once('exit', r); srv.kill(); });
  return seen;
}

// Typed text and `ls` output both keep their non-ASCII characters.
async function utf8(env, what) {
  const { lang, typed, ls } = await shell(env);
  assert.strictEqual(typed, 'né✳', what + ': typed text arrives whole');
  assert.strictEqual(ls, 'fileé', what + ': ls shows the name');
  assert.match(lang, /^(C|en_US)\.UTF-8$/, what + ': LANG');
}

(async () => {
  try {
    await utf8({ ...bare, NO_TMUX: '1' }, 'raw shell');
    assert.strictEqual((await shell({ ...bare, NO_TMUX: '1', LC_CTYPE: 'C' })).lang, '', 'raw shell: a set locale is left alone');
    if (run('tmux', ['-V'])) {
      // A tmux server that already runs (and has no locale) doesn't take the new client's environment: the usual case.
      const tmuxServer = () => { run('tmux', ['kill-server'], bare); run('tmux', ['new-session', '-d', '-s', 'other'], bare); };
      if (tmuxTakesEnv) tmuxServer();
      await utf8(bare, 'tmux');
      if (tmuxTakesEnv) {
        tmuxServer(); run('tmux', ['set-environment', '-g', 'LANG', 'POSIX'], bare);
        assert.strictEqual((await shell(bare)).lang, 'POSIX', "tmux: the running tmux server's own locale is left alone");
      }
    }
    console.log('locale.test: ok');
    cleanup(0);
  } catch (e) { console.error(e); cleanup(1); }
})();
