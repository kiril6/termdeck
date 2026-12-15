// POST one event from inside a termdeck terminal to the server it belongs to. Shared by the agent hook helper
// (td-hook.js) and `termdeck status | notify | ask` (report.js). Node core only.
// Unreachable TD_URL = the server restarted elsewhere (tmux shells keep the old env, #47): use the url it wrote to
// ~/.termdeck/server.json. TD_HOOK_AUTH stays valid across restarts (derived from the persistent ~/.termdeck/token).
const http = require('http');
const fs = require('fs');
const os = require('os');
const path = require('path');

// timeout: ms, 0 = as long as the server holds the request. done gets { status, body }, or null when no server answered.
function postEvent(ev, timeout, done) {
  const { TD_URL, TD_HOOK_AUTH } = process.env;
  const body = JSON.stringify(ev);
  const post = (url, onFail) => {
    let over = false;
    const finish = (fn) => { if (!over) { over = true; fn(); } };
    const fail = () => finish(onFail);
    const req = http.request(new URL('/api/agent-events', url), {
      method: 'POST', timeout,
      headers: { 'Content-Type': 'application/json', 'Content-Length': Buffer.byteLength(body),
                 ...(TD_HOOK_AUTH ? { 'X-TD-Hook-Auth': TD_HOOK_AUTH } : {}) },
    }, (res) => {
      let out = '';
      res.setEncoding('utf8').on('data', (c) => { if (out.length < 16384) out += c; });
      res.on('error', fail).on('end', () => finish(() => done({ status: res.statusCode, body: out })));
    });
    req.on('error', fail).on('timeout', () => { fail(); req.destroy(); });
    req.end(body);
  };
  post(TD_URL, () => {
    let cur; try { cur = JSON.parse(fs.readFileSync(path.join(os.homedir(), '.termdeck', 'server.json'), 'utf8')); } catch {}
    if (!cur || typeof cur.url !== 'string' || cur.url === TD_URL) return done(null);
    try { post(cur.url, () => done(null)); } catch { done(null); }
  });
}

module.exports = { postEvent };
