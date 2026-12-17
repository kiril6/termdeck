// /api/session-kill and /api/orphans — end a terminal without its WebSocket, and sweep tmux sessions nothing owns (#302).
// /api/history — an open terminal's tmux history, read when the user searches all output (#228).
// Same guard as every /api route. Names and ids are validated in sessions.js; this only parses requests.
const express = require('express');

module.exports = function sessionsApi({ apiGuard, sessions }) {
  const r = express.Router();
  r.post('/api/session-kill', apiGuard, (req, res) => res.json({ ok: sessions.killById(req.body?.id) }));
  r.get('/api/orphans', apiGuard, (_req, res) => sessions.listOrphans((names) => res.json({ names })));
  r.post('/api/orphans/kill', apiGuard, (req, res) => {
    const names = Array.isArray(req.body?.names) ? req.body.names.filter((n) => typeof n === 'string').slice(0, 200) : [];
    sessions.killOrphans(names, (killed) => res.json({ killed }));
  });
  r.get('/api/history', apiGuard, (req, res) => sessions.history(String(req.query.id || ''), (e, text) => {
    res.setHeader('Cache-Control', 'no-store');                         // terminal output: nothing may keep a copy
    if (e) res.sendStatus(503);
    else if (text === null) res.sendStatus(204);                        // not in tmux: the browser has the history itself
    else res.type('text/plain').send(text);
  }));
  return r;
};
