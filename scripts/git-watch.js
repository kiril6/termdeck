// The git badge (#34): the branch of each terminal's folder, and whether its repository has uncommitted changes.
// This runs by itself in every folder you `cd` into, so it must never run anything the repository chose. The branch is read
// from .git/HEAD without git. `git status` runs commands named in a repository's own config (core.fsmonitor, filter.*.clean),
// so the dirty mark uses the hardened call below and is left out where the repository brings its own filter.
const fs = require('fs');
const path = require('path');
const { execFile } = require('child_process');

const STATUS_TIMEOUT_MS = 5000;
const ACTIVE_MS = 3000, IDLE_MS = 30_000;   // how often to look for changes: a terminal there printed something / all quiet
const SLOW_FACTOR = 20;                     // a slow repository is asked less often: at most 1/20 of the time is spent on it
const GAVE_UP_MS = 10 * 60 * 1000;          // after a timeout

async function smallFile(f) {               // regular files only: a FIFO or a device would hang the read
  const st = await fs.promises.stat(f);
  if (!st.isFile() || st.size > 4096) throw new Error('not a small regular file');
  return (await fs.promises.readFile(f, 'utf8')).trim();
}
// { root, branch } for the repository containing dir; null outside one.
async function readBranch(dir) {
  for (let root = dir; ; root = path.dirname(root)) {
    const dotGit = path.join(root, '.git');
    const st = await fs.promises.stat(dotGit).catch(() => null);
    if (st) try {
      const gitDir = st.isDirectory() ? dotGit : path.resolve(root, /^gitdir: (.+)$/.exec(await smallFile(dotGit))[1]);   // a worktree's .git is a file
      const head = await smallFile(path.join(gitDir, 'HEAD'));
      const name = /^ref: refs\/heads\/(.+)$/.exec(head)?.[1] || (/^[0-9a-f]{40,64}$/.test(head) ? head.slice(0, 7) : '');   // detached: the short commit id
      // shortcut: a reftable repository keeps its branch elsewhere and shows no badge; ask git once that format is common.
      if (!name || name === '.invalid') return null;
      return { root, branch: name.replace(/[\p{Cc}\p{Cf}]/gu, '').slice(0, 120) };
    } catch { return null; }
    if (path.dirname(root) === root) return null;
  }
}

let noGit = false;   // git is not installed (on a Mac without the developer tools, every call would open an install dialog)
const git = (root, args) => new Promise((resolve) => {
  execFile('git', ['-C', root, '-c', 'core.fsmonitor=false', ...args], {
    timeout: STATUS_TIMEOUT_MS, windowsHide: true,
    // no index write (so no lock your own git could trip over, and no hook), no fetch of a partial clone's missing objects
    env: { ...process.env, GIT_OPTIONAL_LOCKS: '0', GIT_NO_LAZY_FETCH: '1', GIT_ALLOW_PROTOCOL: 'none', GIT_TERMINAL_PROMPT: '0' },
  }, (err, stdout, stderr) => {
    if (err?.code === 'ENOENT' || /xcode-select|xcrun/.test(stderr)) noGit = true;
    resolve({ code: err ? err.code ?? -1 : 0, out: String(stdout), killed: !!err?.killed });
  });
});
// { dirty }: true / false, or missing when it can't be told safely. Untracked files count; changes inside a submodule don't (git
// would have to run in it, with that repository's own config).
async function isDirty(root) {
  const f = await git(root, ['config', '--show-scope', '--get-regexp', '^filter\\..*\\.(clean|process)$']);
  const yours = f.code === 1 || (f.code === 0 && f.out.trim().split('\n').every((l) => /^(system|global|command)\t/.test(l)));   // 1 = none; Git LFS is global
  if (!yours) return { killed: f.killed };
  const s = await git(root, ['status', '--porcelain', '--no-renames', '--ignore-submodules=all']);
  if (s.code === 'ERR_CHILD_PROCESS_STDIO_MAXBUFFER') return { dirty: true };
  return s.code === 0 ? { dirty: !!s.out } : { killed: s.killed };
}

// tick() is called by the folder poll in sessions.js. Only folders with a browser attached are looked at, each once,
// and each repository has one check running at most.
function createGitWatch({ live, send }) {
  const dirs = new Map();     // folder -> { root, branch } | null
  const repos = new Map();    // root -> { branch, at, wait, busy, dirty }
  const reading = new Set();  // folders being read
  const attached = () => [...live.values()].filter((s) => s.ws && s.cwd);

  function push() {
    for (const s of attached()) {
      if (!dirs.has(s.cwd)) continue;
      const d = dirs.get(s.cwd), msg = d && { branch: d.branch, dirty: repos.get(d.root)?.dirty === true };
      const key = JSON.stringify(msg);
      if (key === s.gitSent) continue;
      s.gitSent = key; send(s.ws, { type: 'git', git: msg });
    }
  }
  async function check(root, branch, lastOutput) {
    const r = repos.get(root) || { at: 0, wait: 0 }, now = Date.now();
    if (noGit || r.busy) return;
    if (r.branch === branch && now - r.at < Math.max(r.wait, lastOutput > r.at ? ACTIVE_MS : IDLE_MS)) return;
    repos.set(root, Object.assign(r, { branch, at: now, busy: true }));
    const { dirty, killed } = await isDirty(root);
    Object.assign(r, { dirty, busy: false, wait: killed ? GAVE_UP_MS : (Date.now() - now) * SLOW_FACTOR });
    push();
  }
  function tick() {
    const outputAt = new Map();
    for (const s of attached()) outputAt.set(s.cwd, Math.max(outputAt.get(s.cwd) || 0, s.outAt || 0));
    for (const d of dirs.keys()) if (!outputAt.has(d)) dirs.delete(d);
    const used = new Set([...dirs.values()].map((d) => d?.root));
    for (const [root, r] of repos) if (!used.has(root) && !r.busy) repos.delete(root);
    for (const [dir, at] of outputAt) {
      if (reading.has(dir)) continue;                       // e.g. a network folder that doesn't answer
      reading.add(dir);
      readBranch(dir).then((d) => {
        reading.delete(dir); dirs.set(dir, d);
        push();
        if (d) return check(d.root, d.branch, at);
      }).catch((e) => { reading.delete(dir); console.error('  [git] badge failed:', e.message); });
    }
  }
  return { tick };
}

module.exports = { createGitWatch, readBranch, isDirty };
