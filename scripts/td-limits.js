#!/usr/bin/env node
// Plan limits from Claude Code (#282). It sits in front of your status line command (`termdeck hooks install --limits`):
// Claude Code pipes a JSON reading to that command, this passes it on byte for byte and reports only the 5-hour and
// weekly limits in it to termdeck. The status line is yours: whatever goes wrong here, it must still get its input.
const os = require('os');
const path = require('path');
const { postEvent } = require('./td-post');
const { TD_ID, TD_URL, CLAUDE_CONFIG_DIR } = process.env;
const WINDOWS = [['five_hour', 300], ['seven_day', 10080]];   // field in rate_limits → length in minutes

const chunks = [];
process.stdout.on('error', () => {});                         // a status line that ignores its input closes the pipe
process.stdin.on('data', (c) => { chunks.push(c); process.stdout.write(c); });
process.stdin.on('end', () => {
  process.stdout.end();
  if (!TD_ID || !TD_URL) return;
  let j; try { j = JSON.parse(Buffer.concat(chunks).toString('utf8')); } catch { return; }
  const windows = WINDOWS.map(([k, minutes]) => ({ minutes, used: j?.rate_limits?.[k]?.used_percentage, resetsAt: j?.rate_limits?.[k]?.resets_at }))
    .filter((w) => Number.isFinite(w.used) && Number.isFinite(w.resetsAt));
  if (!windows.length) return;                                // an API key, or no answer yet in this session
  // Limits belong to the login, and each config folder holds one. The folder is enough to tell them apart: no name or e-mail.
  const dir = path.resolve(CLAUDE_CONFIG_DIR || path.join(os.homedir(), '.claude')), home = os.homedir() + path.sep;
  // seq: grows with every answer from the API. Claude Code also re-runs the status line without one, with old numbers.
  postEvent({ id: TD_ID, type: 'limits', agent: 'claude', account: dir.startsWith(home) ? '~/' + dir.slice(home.length) : dir, seq: j.cost?.total_api_duration_ms, windows }, 150, () => {});   // short: Claude Code shows your line only once this ends. A lost reading comes again
});
