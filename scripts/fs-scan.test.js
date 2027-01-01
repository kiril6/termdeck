const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const express = require('express');
const fsApi = require('./fs-api');

test('project scan is guarded, shallow, bounded and skips links and worktrees', async (t) => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'td-scan-'));
  t.after(() => fs.rmSync(root, { recursive:true, force:true }));
  for (const name of ['git-repo', 'node-repo', 'plain', '.hidden', 'node_modules', 'repo-worktrees']) fs.mkdirSync(path.join(root, name));
  fs.mkdirSync(path.join(root, 'git-repo', '.git'));
  fs.writeFileSync(path.join(root, 'node-repo', 'package.json'), '{}');
  fs.writeFileSync(path.join(root, 'repo-worktrees', 'package.json'), '{}');
  fs.mkdirSync(path.join(root, 'plain', 'nested')); fs.writeFileSync(path.join(root, 'plain', 'nested', 'package.json'), '{}');
  fs.symlinkSync(path.join(root, 'git-repo'), path.join(root, 'linked'), 'dir');
  fs.mkdirSync(path.join(root, 'link-marker')); fs.symlinkSync(path.join(root, 'node-repo', 'package.json'), path.join(root, 'link-marker', 'package.json'));
  fs.mkdirSync(path.join(root, 'git-file')); fs.writeFileSync(path.join(root, 'git-file', '.git'), 'gitdir: elsewhere');
  const app = express(); app.use(fsApi({ apiGuard:(req, res, next) => req.headers['x-test'] ? next() : res.sendStatus(403), expandDir:(v) => path.resolve(v || root), safeDir:(v) => { try { return fs.statSync(v).isDirectory(); } catch { return false; } } }));
  const server = app.listen(0, '127.0.0.1'); await new Promise((resolve) => server.once('listening', resolve)); t.after(() => server.close());
  const url = `http://127.0.0.1:${server.address().port}/api/projects/scan?dir=${encodeURIComponent(root)}`;
  assert.equal((await fetch(url)).status, 403);
  let response = await fetch(url, { headers:{ 'x-test':'yes' } }); let data = await response.json();
  assert.deepEqual(data.projects.map((p) => p.name), ['git-file', 'git-repo', 'node-repo']); assert.equal(data.truncated, false);
  if (process.platform !== 'win32' && process.getuid() !== 0) {   // chmod can't lock a folder on Windows or against root
    const locked = path.join(root, 'locked'); fs.mkdirSync(locked); fs.writeFileSync(path.join(locked, 'package.json'), '{}');
    fs.chmodSync(locked, 0);
    try {
      response = await fetch(url, { headers:{ 'x-test':'yes' } }); assert.equal(response.status, 200);
      assert.deepEqual((await response.json()).projects.map((p) => p.name), ['git-file', 'git-repo', 'node-repo']);
    } finally { fs.chmodSync(locked, 0o700); fs.rmSync(locked, { recursive:true }); }
  }
  for (let i = 0; i < 97; i++) { const dir = path.join(root, 'p' + i); fs.mkdirSync(dir); fs.writeFileSync(path.join(dir, 'package.json'), '{}'); }
  response = await fetch(url, { headers:{ 'x-test':'yes' } }); data = await response.json(); assert.equal(data.projects.length, 100); assert.equal(data.truncated, false);
  fs.mkdirSync(path.join(root, 'extra')); fs.writeFileSync(path.join(root, 'extra', 'package.json'), '{}');
  response = await fetch(url, { headers:{ 'x-test':'yes' } }); data = await response.json(); assert.equal(data.projects.length, 100); assert.equal(data.truncated, true);
});
