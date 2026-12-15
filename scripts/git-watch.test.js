// node scripts/git-watch.test.js — the git badge (#34): branch and dirty mark per folder, and a hostile repository can't
// run anything through it. No commits needed: HEAD exists right after `git init` and staged files make a repository dirty.
const assert = require('assert');
const fs = require('fs');
const os = require('os');
const path = require('path');
const { execFileSync } = require('child_process');

if (process.platform === 'win32') { console.log('git-watch.test: skipped (no live folder on Windows, so no badge)'); process.exit(0); }

const tmp = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'td-git-')));
process.env.GIT_CONFIG_GLOBAL = path.join(tmp, 'global'); process.env.GIT_CONFIG_NOSYSTEM = '1';
fs.writeFileSync(process.env.GIT_CONFIG_GLOBAL, '');
const { createGitWatch, readBranch, isDirty } = require('./git-watch');

const git = (dir, ...a) => execFileSync('git', a, { cwd: dir, stdio: ['ignore', 'pipe', 'ignore'] }).toString();
const write = (...p) => { const text = p.pop(), f = path.join(...p); fs.mkdirSync(path.dirname(f), { recursive: true }); fs.writeFileSync(f, text); return f; };
const repo = (name, branch = 'main') => { const d = path.join(tmp, name); fs.mkdirSync(d); git(d, 'init', '-q'); git(d, 'symbolic-ref', 'HEAD', 'refs/heads/' + branch); return d; };
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const until = async (fn, ms = 8000) => { for (let t = 0; t < ms; t += 25) { if (fn()) return true; await sleep(25); } return false; };

(async () => {
  // ── branch ──
  const a = repo('a', 'feat/x'), sub = path.join(a, 'deep', 'er'); fs.mkdirSync(sub, { recursive: true });
  assert.deepStrictEqual(await readBranch(sub), { root: a, branch: 'feat/x' }, 'found from a subfolder');
  assert.strictEqual(await readBranch(tmp), null, 'not a repository');
  assert.strictEqual(await readBranch(path.join(tmp, 'gone')), null, 'a folder that no longer exists');
  const wt = path.join(tmp, 'wt');                                     // what `git worktree add` leaves: .git is a file
  write(a, '.git', 'worktrees', 'wt', 'HEAD', 'ref: refs/heads/agent-1\n'); write(wt, '.git', `gitdir: ${a}/.git/worktrees/wt\n`);
  assert.deepStrictEqual(await readBranch(wt), { root: wt, branch: 'agent-1' }, 'worktree');
  const odd = repo('odd');
  for (const [head, want] of [['0123456789abcdef0123456789abcdef01234567\n', '0123456'], ['ref: refs/heads/a‮b\x1b[31m\n', 'ab[31m'], ['garbage', null], ['ref: refs/heads/' + 'x'.repeat(5000), null]]) {
    write(odd, '.git', 'HEAD', head);
    assert.strictEqual((await readBranch(odd))?.branch ?? null, want, JSON.stringify(head.slice(0, 40)));
  }
  fs.rmSync(path.join(odd, '.git', 'HEAD')); execFileSync('mkfifo', [path.join(odd, '.git', 'HEAD')]);   // a HEAD that never ends must not hang the server
  assert.strictEqual(await Promise.race([readBranch(odd), sleep(2000).then(() => 'hung')]), null, 'a FIFO is not read');

  // ── dirty ──
  assert.deepStrictEqual(await isDirty(a), { dirty: false });
  write(a, 'new.txt', 'x'); assert.deepStrictEqual(await isDirty(a), { dirty: true }, 'untracked');
  git(a, 'add', '.'); assert.deepStrictEqual(await isDirty(a), { dirty: true }, 'staged');
  const index = path.join(a, '.git', 'index'), before = fs.readFileSync(index);
  fs.utimesSync(path.join(a, 'new.txt'), 1, 1); await isDirty(a);       // a plain `git status` would refresh the index here
  assert.ok(fs.readFileSync(index).equals(before), 'the index is never written, so your own git never meets a lock');

  fs.writeFileSync(process.env.GIT_CONFIG_GLOBAL, '[filter "lfs"]\n\tclean = cat\n');
  assert.deepStrictEqual(await isDirty(a), { dirty: true }, 'your own global filter (Git LFS) is fine');
  fs.writeFileSync(process.env.GIT_CONFIG_GLOBAL, '');

  // ── a hostile repository ──
  const marks = () => fs.readdirSync(tmp).filter((f) => f.startsWith('RAN-'));
  const cmd = (name) => `touch '${path.join(tmp, 'RAN-' + name)}'; cat`;
  const trap = (name, setup, want) => ({ name, dir: repo(name), setup, want });
  const tracked = (d) => { write(d, 'a.txt', 'one'); write(d, '.gitattributes', '*.txt filter=x\n'); git(d, 'add', '.'); };
  const touch = (d) => { write(d, 'a.txt', 'two'); };                  // same size, new time: git has to compare the content
  const traps = [
    trap('fsmonitor', (d) => { tracked(d); git(d, 'config', 'core.fsmonitor', cmd('fsmonitor')); touch(d); }, { dirty: true }),
    trap('filter', (d) => { tracked(d); git(d, 'config', 'filter.x.clean', cmd('filter')); touch(d); }, undefined),
    trap('include', (d) => { tracked(d); git(d, 'config', 'include.path', write(tmp, 'inc', `[filter "x"]\n\tclean = ${JSON.stringify(cmd('include'))}\n`)); touch(d); }, undefined),
    trap('hook', (d) => { tracked(d); fs.chmodSync(write(d, '.git', 'hooks', 'post-index-change', '#!/bin/sh\n' + cmd('hook') + ' </dev/null\n'), 0o755); touch(d); }, { dirty: true }),
    trap('submodule', (d) => {
      const s = path.join(d, 'sub'); fs.mkdirSync(s); git(s, 'init', '-q'); tracked(s); git(s, 'config', 'core.fsmonitor', cmd('submodule')); touch(s);
      git(d, 'update-index', '--add', '--cacheinfo', '160000,' + '1'.repeat(40) + ',sub');
    }, { dirty: true }),
    trap('lazyfetch', (d) => {                                         // a partial clone whose commit is missing: git fetches it from the "remote"
      write(d, '.git', 'refs', 'heads', 'main', '2'.repeat(40) + '\n');
      for (const [k, v] of [['core.repositoryformatversion', '1'], ['extensions.partialClone', 'origin'], ['remote.origin.promisor', 'true'],
        ['protocol.ext.allow', 'always'], ['remote.origin.url', `ext::sh -c touch% '${path.join(tmp, 'RAN-lazyfetch')}'`]]) git(d, 'config', k, v);
    }, undefined),
  ];
  for (const t of traps) t.setup(t.dir);
  if (marks().length) for (const m of marks()) fs.rmSync(path.join(tmp, m));   // setting up may trip them
  const live = new Map(traps.map((t) => [t.name, { ws: {}, cwd: t.dir, outAt: 0 }]));
  const got = new Map(), w = createGitWatch({ live, send: (ws, m) => { for (const [id, s] of live) if (s.ws === ws) got.set(id, [...(got.get(id) || []), m.git]); } });
  w.tick();
  assert.ok(await until(() => got.size === traps.length), 'every folder shows its branch');
  await sleep(1500);
  for (const t of traps) {
    assert.deepStrictEqual(await isDirty(t.dir).then((r) => r.dirty), t.want?.dirty, t.name + ': dirty mark');
    assert.deepStrictEqual(got.get(t.name).at(-1), { branch: 'main', dirty: t.want?.dirty === true }, t.name + ': badge');
  }
  assert.deepStrictEqual(marks(), [], 'nothing the repository named was run');
  for (const t of traps) try { git(t.dir, 'status'); } catch {}         // the traps are real: a plain git status springs them
  for (const n of ['fsmonitor', 'filter', 'include']) assert.ok(marks().includes('RAN-' + n), n + ' trap works');
  console.log('  sprung by a plain git status: ' + marks().map((m) => m.slice(4)).join(', '));

  // ── following a terminal ──
  const s = { ws: {}, cwd: tmp, outAt: 0 }, quiet = { ws: null, cwd: a }, log = [];
  const w2 = createGitWatch({ live: new Map([['s', s], ['q', quiet]]), send: (_ws, m) => log.push(m.git) });
  const next = async (n, why) => {                                      // keeps ticking, as the server does: a slow git is asked less often
    for (const t0 = Date.now(); log.length < n && Date.now() - t0 < 30000; await sleep(250)) w2.tick();
    assert.ok(log.length >= n, why); return log.at(-1);
  };
  assert.strictEqual(await next(1, 'says so outside a repository'), null);
  s.cwd = sub; await next(3, 'cd into a repository: the branch first, then the mark');
  assert.deepStrictEqual(log.slice(1), [{ branch: 'feat/x', dirty: false }, { branch: 'feat/x', dirty: true }]);
  git(a, 'symbolic-ref', 'HEAD', 'refs/heads/other');
  assert.deepStrictEqual(await next(4, 'branch switch'), { branch: 'other', dirty: true });
  w2.tick(); await sleep(300); assert.strictEqual(log.length, 4, 'nothing new, nothing sent');
  git(a, 'rm', '-q', '--cached', 'new.txt'); fs.rmSync(path.join(a, 'new.txt'));
  await sleep(3100); w2.tick(); await sleep(300); assert.strictEqual(log.length, 4, 'a quiet folder is left alone for a while');
  s.outAt = Date.now();
  assert.deepStrictEqual(await next(5, 'output there: looked at again'), { branch: 'other', dirty: false });
  s.gitSent = undefined; assert.deepStrictEqual(await next(6, 'sent again to a browser that reattached'), { branch: 'other', dirty: false });
  console.log('git-watch.test: ok');
})().then(() => 0, (e) => { console.error(e); return 1; }).then((code) => { fs.rmSync(tmp, { recursive: true, force: true }); process.exit(code); });
