#!/usr/bin/env node
// CI guard (#85): token usage the hook helper reads from a CLI transcript on `stop`. Pins the two traps that
// make these numbers wrong: Claude repeats a message once per streamed block (a naive sum double-counts), and
// cache reads must stay out of `tokens`. Unknown CLI / unreadable / non-.jsonl transcript must send nothing.
const fs = require('fs'), os = require('os'), path = require('path'), http = require('http');
const { spawn } = require('child_process');
const HOOK = path.join(__dirname, 'td-hook.js');
const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'td-usage-'));
const write = (name, rows) => { const f = path.join(dir, name); fs.writeFileSync(f, rows.map((r) => JSON.stringify(r)).join('\n') + '\n'); return f; };
const asst = (id, input, out, cw, cr) => ({ type: 'assistant', message: { id, usage: { input_tokens: input, output_tokens: out, cache_creation_input_tokens: cw, cache_read_input_tokens: cr } } });

const claude = write('c.jsonl', [
  { type: 'user', message: { content: 'hi' } },
  asst('m1', 2, 10, 100, 1000), asst('m1', 2, 10, 100, 1000),            // same message streamed in two blocks
  asst('m2', 3, 20, 0, 2000), asst('m2', 3, 20, 0, 2000), asst('m2', 3, 20, 0, 2000),
  { type: 'assistant', message: { id: 'm3', content: 'no usage' } },
]);
const codex = write('x.jsonl', [
  { type: 'event_msg', payload: { type: 'token_count', info: { total_token_usage: { input_tokens: 100, cached_input_tokens: 40, output_tokens: 5, total_tokens: 105 } } } },
  { type: 'event_msg', payload: { type: 'token_count', info: { total_token_usage: { input_tokens: 300, cached_input_tokens: 100, output_tokens: 20, total_tokens: 320 } } } },
]);
const text = write('t.txt', [{}]);
// #230: a sub-agent's messages are in files of their own, next to the transcript.
const withSubs = (name, main, subs) => { const f = write(name + '.jsonl', main); fs.mkdirSync(path.join(dir, name, 'subagents'), { recursive: true }); for (const [n, rows] of Object.entries(subs)) write(path.join(name, 'subagents', n), rows); return f; };
const subs = withSubs('s', [asst('m1', 2, 10, 100, 1000)], {
  'agent-a1.jsonl': [asst('m1', 2, 10, 100, 1000), asst('s1', 1, 5, 50, 700), asst('s1', 1, 5, 50, 700)],   // m1: already counted as the main agent's
  'agent-a2.jsonl': [asst('s1', 1, 5, 50, 700), asst('s2', 4, 6, 0, 300)],                                  // s1: also in the other file
  'agent-a2.meta.json': [asst('s3', 900, 0, 0, 0)], 'notes.jsonl': [asst('s4', 900, 0, 0, 0)],
});
const early = withSubs('e', [{ type: 'user', message: { content: 'hi' } }], { 'agent-a1.jsonl': [asst('s1', 1, 5, 50, 700)] });
const big = withSubs('b', [asst('m1', 2, 10, 100, 1000)], { 'agent-a1.jsonl': [asst('s1', 1, 5, 50, 700)], 'agent-a2.jsonl': [] });
fs.truncateSync(path.join(dir, 'b', 'subagents', 'agent-a2.jsonl'), 48 << 20);   // sparse; together over the budget
const odd = write('o.jsonl', [asst('m1', 2, 10, 100, 1000)]); fs.mkdirSync(path.join(dir, 'o')); write(path.join('o', 'subagents'), []);   // not a folder

function run(agent, payload) {
  return new Promise((resolve) => {
    let body = '';
    const srv = http.createServer((q, s) => { let b = ''; q.on('data', (c) => { b += c; }).on('end', () => { body = b; s.statusCode = 204; s.end(); }); });
    srv.listen(0, '127.0.0.1', () => {
      const p = spawn(process.execPath, [HOOK, agent], { env: { PATH: process.env.PATH, TD_ID: 't', TD_URL: 'http://127.0.0.1:' + srv.address().port } });
      p.on('close', () => { srv.close(); resolve(body ? JSON.parse(body) : null); });
      p.stdin.end(JSON.stringify(payload));
    });
  });
}
let bad = 0;
const ck = (n, ok) => { if (!ok) { bad++; console.error('✗ ' + n); } };
(async () => {
  let e = await run('claude', { hook_event_name: 'Stop', transcript_path: claude });
  ck('claude: per-message-id sum, no double count', e.tokens === (2 + 10 + 100) + (3 + 20));        // 135, not 270+
  ck('claude: cache reads separate', e.cacheTokens === 3000);
  ck('claude: no sub-agents is an explicit zero', e.subTokens === 0 && e.subCacheTokens === 0);
  e = await run('claude', { hook_event_name: 'Stop', transcript_path: subs });
  ck('sub-agents: counters of their own, each message once', e.tokens === 112 && e.cacheTokens === 1000 && e.subTokens === 56 + 10 && e.subCacheTokens === 1000);
  e = await run('claude', { hook_event_name: 'Stop', transcript_path: early });
  ck('sub-agents: sent while the main total is still zero', !('tokens' in e) && e.subTokens === 56);
  for (const [name, f] of [['over budget', big], ['unreadable', odd]]) {
    e = await run('claude', { hook_event_name: 'Stop', transcript_path: f });
    ck('sub-agents ' + name + ': left out, main kept', e.tokens === 112 && !('subTokens' in e) && !('subCacheTokens' in e));
  }
  e = await run('codex', { hook_event_name: 'Stop', transcript_path: codex });
  ck('codex: last cumulative count minus cached', e.tokens === 220 && e.cacheTokens === 100 && !('subTokens' in e));
  e = await run('claude', { hook_event_name: 'PreToolUse', tool_name: 'Bash', transcript_path: claude });
  ck('only `stop` carries usage', !('tokens' in e));
  e = await run('gemini', { hook_event_name: 'Stop', transcript_path: claude });
  ck('unknown CLI sends nothing', !('tokens' in e));
  e = await run('claude', { hook_event_name: 'Stop', transcript_path: path.join(dir, 'missing.jsonl') });
  ck('missing transcript sends nothing', !('tokens' in e) && !('subTokens' in e));
  e = await run('claude', { hook_event_name: 'Stop', transcript_path: text });
  ck('non-.jsonl transcript sends nothing', !('tokens' in e));
  fs.rmSync(dir, { recursive: true, force: true });
  console.log(bad ? bad + ' failed' : 'usage ok');
  process.exit(bad ? 1 : 0);
})();
