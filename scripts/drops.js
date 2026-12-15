// /api/drop — a file dropped or an image pasted on a terminal (#283). A browser never tells a page the real path of a
// file, so it is saved here, one folder per terminal, and the browser pastes that path. Nothing is ever run or unpacked.
const express = require('express');
const crypto = require('crypto');
const fs = require('fs');
const os = require('os');
const path = require('path');
const { pipeline } = require('stream/promises');

const DROPS = path.join(os.homedir(), '.termdeck', 'drops');
const MAX_FILE = 25 * 1024 * 1024;
const KEEP_MS = 7 * 24 * 60 * 60 * 1000;
const VALID_ID = /^[A-Za-z0-9_-]{1,64}$/;   // the same ids a terminal's socket accepts; nothing in it can leave DROPS

// The name is only a hint for you and the agent: letters, digits and "-" survive, so the path needs no care in any shell.
function safeName(name) {
  const [, stem, ext] = /^(.*?)(?:\.([A-Za-z0-9]{1,10}))?$/s.exec(String(name || ''));
  const s = stem.normalize('NFKD').replace(/\p{M}/gu, '').replace(/[^A-Za-z0-9]+/g, '-').slice(0, 40).replace(/^-|-$/g, '') || 'file';
  return `${s}-${crypto.randomBytes(4).toString('hex')}${ext ? '.' + ext.toLowerCase() : ''}`;
}
// The terminal was closed: its files go with it.
function removeDrops(id) {
  if (VALID_ID.test(id)) fs.rm(path.join(DROPS, id), { recursive: true, force: true }, () => {});
}
// Whatever is older than a week, e.g. from a terminal that ended while the server was down.
async function sweepDrops(now = Date.now()) {
  for (const d of await fs.promises.readdir(DROPS, { withFileTypes: true }).catch(() => [])) {
    if (!d.isDirectory() || !VALID_ID.test(d.name)) continue;
    const dir = path.join(DROPS, d.name);
    for (const f of await fs.promises.readdir(dir).catch(() => [])) try {
      const p = path.join(dir, f);
      if (now - (await fs.promises.lstat(p)).mtimeMs > KEEP_MS) await fs.promises.unlink(p);
    } catch {}
    await fs.promises.rmdir(dir).catch(() => {});                  // only goes when empty
  }
}

function dropsApi({ apiGuard, live }) {
  sweepDrops(); setInterval(sweepDrops, 24 * 60 * 60 * 1000).unref();
  const r = express.Router();
  r.post('/api/drop', apiGuard, async (req, res) => {
    const id = String(req.query.id || ''), s = VALID_ID.test(id) ? live.get(id) : null;
    const size = Number(req.headers['content-length']);             // node never reads more than this from the request
    const no = (status, error) => res.set('Connection', 'close').status(status).json({ error });   // the unread file isn't worth receiving
    if (!s) return no(404, 'no such terminal');
    if (s.isLog) return no(403, 'this terminal is read-only');
    if (!req.is('application/octet-stream')) return no(415, 'send the file as application/octet-stream');
    if (!Number.isInteger(size)) return no(411, 'the file size is missing');
    if (size > MAX_FILE) return no(413, `the file is larger than ${MAX_FILE / 1024 / 1024} MB`);
    const dir = path.join(DROPS, id), file = path.join(dir, safeName(req.query.name));
    try {
      await fs.promises.mkdir(dir, { recursive: true, mode: 0o700 });
      await pipeline(req, fs.createWriteStream(file, { flags: 'wx', mode: 0o600 }));
    } catch (e) {                                                    // disk full, or the browser went away half-way
      fs.rm(file, { force: true }, () => {});
      if (!res.headersSent && !res.destroyed) no(500, 'could not save the file' + (e.code ? ` (${e.code})` : ''));
      return;
    }
    if (live.get(id) !== s) {                                        // closed meanwhile; only this file goes, a tmux shell may still use the others
      fs.rm(file, { force: true }, () => fs.rmdir(dir, () => {}));
      return no(404, 'the terminal was closed');
    }
    res.json({ path: file });
  });
  return r;
}

module.exports = { dropsApi, removeDrops, sweepDrops, safeName, DROPS, MAX_FILE };
